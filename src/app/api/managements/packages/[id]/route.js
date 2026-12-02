import { prisma } from "@/lib/prisma";
import { notDeleted, notFound, parseBody, prismaErrorResponse } from "@/lib/api";
import { addNewServicesToSubscriptions } from "@/lib/billing/subscriptions";
import { pendingPriceNotices, recordPriceChange, repricePendingOrders } from "@/lib/billing/price-changes";
import { requireAdminApi } from "@/lib/session";
import { packageSchema } from "@/lib/validations";
import { PACKAGE_ERRORS } from "../shared";
import { diffChanges, logAudit } from "@/lib/audit/log";

// Багц засна. Худалдаж авсан захиалгууд хуулбартай тул тоо, үнийн өөрчлөлт зөвхөн шинэ худалдан
// авалтад нөлөөлнө. Харин шинээр нэмсэн үйлчилгээ идэвхтэй захиалгуудад ч нэмэгдэнэ.
// Суурь үнэ эсвэл хугацаа өөрчлөгдвөл тэр багц руу хүлээгдэж буй ахиулах захиалгын барьсан дүнг
// дахин тооцно. Суурь үнийн өөрчлөлтийг бүртгэж, хариунд мэдээлээгүй өөрчлөлтүүдийг буцаана
// (админ байгууллагын админуудад мэдээлэх эсэхийг шийднэ: /api/managements/packages/price-notices).
export async function PATCH(request, ctx) {
  const { error, session } = await requireAdminApi();
  if (error) return error;

  const { data, error: invalid } = await parseBody(request, packageSchema);
  if (invalid) return invalid;

  const { id } = await ctx.params;
  const exists = await prisma.package.findFirst({
    where: { id, ...notDeleted },
    include: { items: { select: { service: true, quota: true, unitPrice: true } } },
  });
  if (!exists) return notFound(PACKAGE_ERRORS.notFound);

  const { items, ...rest } = data;
  try {
    const added = await prisma.$transaction(async (tx) => {
      await tx.packageItem.deleteMany({ where: { packageId: id } });
      await tx.package.update({ where: { id }, data: { ...rest, items: { create: items } } });
      if (rest.basePrice !== exists.basePrice) {
        await recordPriceChange(tx, { packageId: id, oldPrice: exists.basePrice, newPrice: rest.basePrice, userId: session.user.id });
      }
      return addNewServicesToSubscriptions(tx, id, items);
    });
    const priceChanged = rest.basePrice !== exists.basePrice;
    // Үнэ, хугацаа өөрчлөгдөх эсвэл багц идэвхгүй болоход барьсан дүнг дахин тооцно (идэвхгүй бол цуцалж буцаана)
    const repriced =
      priceChanged || (rest.durationDays ?? null) !== exists.durationDays || rest.status !== exists.status
        ? await repricePendingOrders(id, { userId: session.user.id })
        : { adjusted: 0, cancelled: 0 };
    await logAudit({
      action: "package.update",
      actor: session.user,
      organizationId: null,
      entity: { type: "Package", id },
      summary: `"${rest.name}" багцыг өөрчлөв`,
      changes: diffChanges(exists, data),
      metadata: { addedToSubscriptions: added, repriced },
    });
    return Response.json({
      ok: true,
      addedToSubscriptions: added,
      repriced,
      priceChanged,
      // Мэдээлээгүй (энэ болон өмнөх) үнийн өөрчлөлттэй багцууд
      priceNotices: priceChanged ? (await pendingPriceNotices()).packages : [],
    });
  } catch (err) {
    return prismaErrorResponse(err, PACKAGE_ERRORS);
  }
}

// Soft delete. Худалдаж авсан захиалгуудад нөлөөлөхгүй.
export async function DELETE(request, ctx) {
  const { error, session } = await requireAdminApi();
  if (error) return error;

  const { id } = await ctx.params;
  try {
    const { name } = await prisma.package.update({
      where: { id, ...notDeleted },
      data: { status: "DELETED" },
      select: { name: true },
    });
    // Энэ багц руу хүлээгдэж буй ахиулах, бууруулах захиалгыг цуцалж барьсныг буцаана
    const repriced = await repricePendingOrders(id, { userId: session.user.id });
    await logAudit({
      action: "package.delete",
      actor: session.user,
      organizationId: null,
      entity: { type: "Package", id },
      summary: `"${name}" багцыг устгав`,
      metadata: { repriced },
    });
    return Response.json({ ok: true });
  } catch (err) {
    return prismaErrorResponse(err, PACKAGE_ERRORS);
  }
}
