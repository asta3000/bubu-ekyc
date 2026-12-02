import { prisma } from "@/lib/prisma";
import { parseBody } from "@/lib/api";
import { repriceAllPendingOrders } from "@/lib/billing/price-changes";
import { requireAdminApi } from "@/lib/session";
import { annualPlanSettingsSchema } from "@/lib/validations";
import { diffChanges, logAudit } from "@/lib/audit/log";

// Багцыг жилээр худалдан авах үеийн хөнгөлөлтийн хувь, хүчинтэй хоногийг хадгална.
// Дараагийн худалдан авалт, сунгалтаас үйлчилнэ. Жилийн үнэ өөрчлөгдөх тул хүлээгдэж буй ахиулах
// захиалгын барьсан дүнг дахин тооцно.
export async function PUT(request) {
  const { error, session } = await requireAdminApi();
  if (error) return error;

  const { data, error: invalid } = await parseBody(request, annualPlanSettingsSchema);
  if (invalid) return invalid;

  const select = { annualDiscountRate: true, annualDurationDays: true };
  const before = await prisma.systemSetting.findUnique({ where: { id: "system" }, select });
  await prisma.systemSetting.upsert({
    where: { id: "system" },
    update: { ...data, updatedById: session.user.id },
    create: { id: "system", ...data, updatedById: session.user.id },
  });
  const changed =
    before?.annualDiscountRate !== data.annualDiscountRate || before?.annualDurationDays !== data.annualDurationDays;
  const repriced = changed ? await repriceAllPendingOrders({ userId: session.user.id }) : { adjusted: 0, cancelled: 0 };
  await logAudit({
    action: "settings.annual_plan",
    actor: session.user,
    organizationId: null,
    summary: `Жилийн багц: хөнгөлөлт ${data.annualDiscountRate}%, хугацаа ${data.annualDurationDays} хоног болгов`,
    changes: diffChanges(before, data),
    metadata: { repriced },
  });
  const notes = [
    repriced.adjusted && `${repriced.adjusted} ахиулах, бууруулах захиалгын барьсан дүнг дахин тооцлоо`,
    repriced.cancelled && `${repriced.cancelled} ахиулах, бууруулах захиалга шинэ үнээр боломжгүй тул цуцлагдаж, барьсан дүн буцлаа`,
  ].filter(Boolean);
  return Response.json({ message: `Тохиргоо хадгалагдлаа${notes.length ? `. ${notes.join(". ")}.` : ""}` });
}
