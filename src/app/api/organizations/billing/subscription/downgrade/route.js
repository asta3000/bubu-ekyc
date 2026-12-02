import { parseBody } from "@/lib/api";
import { requireBillingAdminApi, requireBillingApi } from "@/lib/billing/access";
import { PlanChangeError, cancelDowngrade, orderDowngrade } from "@/lib/billing/plan-changes";
import { formatDate, formatMoney } from "@/lib/format";
import { planChangeSchema } from "@/lib/validations";
import { consentGate } from "@/lib/terms";
import { logAudit } from "@/lib/audit/log";

// Жилийн багцыг хугацаа дуусахад хямд багц руу (жилээр) сунгах захиалга (ORG_ADMIN). Шилжих багцын
// жилийн үнийг хэтэвчнээс барина.
export async function POST(request) {
  const { error, session, organization } = await requireBillingAdminApi();
  if (error) return error;

  const { data, error: invalid } = await parseBody(request, planChangeSchema);
  if (invalid) return invalid;
  const gate = await consentGate({
    organizationId: organization.id,
    packageId: data.packageId,
    accepted: data.consents,
    user: session.user,
    context: "downgrade",
  });
  if (gate.response) return gate.response;

  try {
    const downgrade = await orderDowngrade({ organizationId: organization.id, packageId: data.packageId, userId: session.user.id });
    await gate.record();
    const when = formatDate(downgrade.effectiveAt);
    await logAudit({
      action: "billing.downgrade_order",
      actor: session.user,
      organizationId: organization.id,
      summary: `Жилийн хугацаа дуусахад (${when}) "${downgrade.name}" багц руу бууруулах захиалга өгч ${formatMoney(downgrade.amount)} барив`,
      metadata: { packageId: data.packageId, amount: downgrade.amount },
    });
    return Response.json(
      { message: `${when}-нд "${downgrade.name}" багц руу жилээр шилжинэ. ${formatMoney(downgrade.amount)} хэтэвчнээс барьлаа.` },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof PlanChangeError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}

// Бууруулах захиалгыг цуцлах (бүх хэрэглэгч)
export async function DELETE() {
  const { error, session, organization } = await requireBillingApi();
  if (error) return error;
  try {
    const refunded = await cancelDowngrade({ organizationId: organization.id, userId: session.user.id });
    await logAudit({
      action: "billing.downgrade_cancel",
      actor: session.user,
      organizationId: organization.id,
      summary: `Багц бууруулах захиалгыг цуцлав${refunded ? ` (барьсан ${formatMoney(refunded)} буцав)` : ""}`,
    });
    return Response.json({
      message: refunded ? `Бууруулах захиалга цуцлагдаж, барьсан ${formatMoney(refunded)} хэтэвчинд буцлаа` : "Бууруулах захиалга цуцлагдлаа",
    });
  } catch (err) {
    if (err instanceof PlanChangeError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
