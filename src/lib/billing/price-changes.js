import { prisma } from "@/lib/prisma";
import { appAction, orgAdminEmails, sendEach } from "@/lib/admin-notify";
import { logAudit } from "@/lib/audit/log";
import { formatDate, formatMoney } from "@/lib/format";
import { annualPlanSettings } from "./annual-plan";
import { LOCKED_TRANSACTION } from "./payments";
import { annualTerms, upgradeQuote } from "./services";
import { InsufficientFundsError, holdFunds, lockWallet, releaseFunds } from "./wallet";

// Багцын суурь үнэ эсвэл жилийн хөнгөлөлтийн өөрчлөлт.
//  - Хүлээгдэж буй ахиулах (PackageUpgrade PENDING) ба бууруулах (Subscription.nextPackageAmount)
//    захиалгын барьсан дүнг шинэ жилийн үнээр дахин тооцно: зөрүүг нэмж барих эсвэл илүүг хэтэвчинд
//    буцаана. Шинэ үнээр боломжгүй болсон (ахиулахад илүү үнэтэй биш, бууруулахад хямд биш, жилийн
//    нөхцөлгүй) эсвэл нэмж барих үлдэгдэл хүрэлцэхгүй бол захиалгыг цуцалж барьсныг буцаана.
//  - Энгийн автомат сунгалт мөнгө барьдаггүй, сунгах үедээ тухайн үеийн үнээр суутгана.
//  - Өөрчлөлтийг PackagePriceChange-д бүртгэж, админ шийдвэрлэх үед мэдээлээгүй бүх өөрчлөлтийг
//    байгууллагын админуудад (ORG_ADMIN) нэг имэйлд багтааж мэдээлнэ.

const KIND = {
  upgrade: { label: "ахиулах", title: "Багц ахиулах", entity: "PackageUpgrade", repriced: "billing.upgrade_repriced", cancelled: "billing.upgrade_cancel" },
  downgrade: { label: "бууруулах", title: "Багц бууруулах", entity: "Subscription", repriced: "billing.downgrade_repriced", cancelled: "billing.downgrade_cancel" },
};

// Нэг захиалгын барьсан дүнг шинэ дүн рүү тааруулна (transaction дотор, хэтэвч түгжигдсэн).
//   held: одоо барьсан, amount: шинэ дүн (null бол боломжгүй → цуцална)
//   save(amount) / cancel(): захиалгыг шинэчлэх / цуцлах
// Буцаах: { type: "adjusted" | "cancelled", ... } эсвэл өөрчлөлтгүй бол null
async function adjustHold(tx, { kind, pkg, organizationId, userId, held, amount, unchanged, save, cancel, effectiveAt }) {
  const { label } = KIND[kind];
  const cancelWith = async (reason) => {
    await cancel();
    if (held > 0) {
      await releaseFunds(tx, {
        organizationId,
        amount: held,
        description: `"${pkg.name}" багцын жилийн үнэ өөрчлөгдсөн тул ${label} захиалгыг цуцалж барьсныг буцаав (${reason})`,
        userId,
      });
    }
    return { type: "cancelled", reason, previous: held, effectiveAt };
  };
  if (amount === null) return cancelWith(`шинэ үнээр ${label} боломжгүй`);
  const diff = amount - held;
  if (diff === 0 && unchanged) return null;
  const description = `"${pkg.name}" багцын жилийн үнэ өөрчлөгдсөн тул ${label} захиалгын барьсан дүнг ${formatMoney(held)}-өөс ${formatMoney(amount)} болгов`;
  if (diff > 0) {
    try {
      await holdFunds(tx, { organizationId, amount: diff, description, userId });
    } catch (error) {
      if (!(error instanceof InsufficientFundsError)) throw error;
      return cancelWith(`нэмж барих ${formatMoney(diff)} хэтэвчинд хүрэлцээгүй`);
    }
  } else if (diff < 0) {
    await releaseFunds(tx, { organizationId, amount: -diff, description, userId });
  }
  await save(amount);
  return { type: "adjusted", previous: held, amount, effectiveAt };
}

// Аудит лог, цуцлагдсан бол тухайн байгууллагын админуудад имэйл
async function reportHold(result, { kind, pkg, packageId, organizationId, entityId, userId }) {
  const { label, title, entity } = KIND[kind];
  await logAudit({
    action: KIND[kind][result.type],
    actor: userId ? { id: userId } : null,
    organizationId,
    entity: { type: entity, id: entityId },
    summary:
      result.type === "adjusted"
        ? `"${pkg.name}" багцын жилийн үнэ өөрчлөгдсөн тул ${label} захиалгын барьсан дүн ${formatMoney(result.previous)} → ${formatMoney(result.amount)} болов`
        : `"${pkg.name}" багцын жилийн үнэ өөрчлөгдсөн тул ${label} захиалга цуцлагдаж ${formatMoney(result.previous)} буцав (${result.reason})`,
    metadata: { packageId, ...result },
  });
  if (result.type !== "cancelled") return;
  await sendEach(await orgAdminEmails(organizationId), `VerdecX: ${title} захиалга цуцлагдлаа`, {
    heading: `${title} захиалга цуцлагдлаа`,
    lines: [
      `"${pkg.name}" багцын жилийн үнэ өөрчлөгдсөн тул ${formatDate(result.effectiveAt)}-нд хэрэгжих ${label} захиалга цуцлагдлаа (${result.reason}).`,
      `Барьсан ${formatMoney(result.previous)} хэтэвчинд буцаагдлаа. Шаардлагатай бол шинэ үнээр дахин захиална уу.`,
    ],
    action: appAction("Багц, төлбөр", "/organizations/billing"),
  });
}

// Ахиулах захиалгын шинэ дүн. null бол шинэ үнээр ахиулах боломжгүй (цуцална).
function upgradeAmount(upgrade, annualPrice) {
  const subscription = upgrade.subscription;
  if (annualPrice === null || annualPrice <= subscription.basePrice) return null;
  if (upgrade.renewal) return annualPrice;
  // Захиалга өгсөн үеийн сараар (үлдсэн сарын тоо өөрчлөгдөхгүй)
  return upgradeQuote(subscription, annualPrice, upgrade.createdAt)?.amount ?? null;
}

// Багцын жилийн үнэ өөрчлөгдсөний дараа тэр багц руу ахиулах, бууруулах захиалгуудыг дахин тооцно.
// Буцаах: { adjusted, cancelled } (захиалгын тоо)
export async function repricePendingOrders(packageId, { userId = null } = {}) {
  const [pkg, settings] = await Promise.all([
    prisma.package.findUnique({ where: { id: packageId }, select: { name: true, basePrice: true, durationDays: true, status: true } }),
    annualPlanSettings(),
  ]);
  const annualPrice = pkg?.status === "ACTIVE" ? (annualTerms(pkg, settings)?.price ?? null) : null;
  const [upgrades, downgrades] = await Promise.all([
    prisma.packageUpgrade.findMany({ where: { packageId, status: "PENDING" }, select: { id: true, organizationId: true } }),
    // Барьдаг болохоос өмнөх (nextPackageAmount хоосон) захиалга сунгах үед үлдэгдлээс суутгана
    prisma.subscription.findMany({
      where: { nextPackageId: packageId, status: "ACTIVE", nextPackageAmount: { not: null } },
      select: { id: true, organizationId: true },
    }),
  ]);
  const summary = { adjusted: 0, cancelled: 0 };
  const run = async (kind, id, organizationId, adjust) => {
    const result = await prisma.$transaction(async (tx) => {
      await lockWallet(tx, organizationId);
      return adjust(tx);
    }, LOCKED_TRANSACTION);
    if (!result) return;
    summary[result.type]++;
    await reportHold(result, { kind, pkg, packageId, organizationId, entityId: id, userId });
  };

  for (const { id, organizationId } of upgrades) {
    await run("upgrade", id, organizationId, async (tx) => {
      const upgrade = await tx.packageUpgrade.findUnique({
        where: { id },
        include: { subscription: { select: { basePrice: true, annual: true, startsAt: true, expiresAt: true, durationDays: true, periodDays: true, autoRenew: true } } },
      });
      // Зэрэг ирсэн хүсэлт хэрэгжүүлсэн эсвэл цуцалсан байж болно
      if (upgrade?.status !== "PENDING") return null;
      return adjustHold(tx, {
        kind: "upgrade",
        pkg,
        organizationId,
        userId,
        held: upgrade.amount,
        amount: upgradeAmount(upgrade, annualPrice),
        unchanged: upgrade.annualPrice === annualPrice,
        effectiveAt: upgrade.effectiveAt,
        save: (amount) => tx.packageUpgrade.update({ where: { id }, data: { amount, annualPrice } }),
        cancel: () => tx.packageUpgrade.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() } }),
      });
    });
  }

  for (const { id, organizationId } of downgrades) {
    await run("downgrade", id, organizationId, async (tx) => {
      const subscription = await tx.subscription.findUnique({ where: { id } });
      if (subscription?.status !== "ACTIVE" || subscription.nextPackageId !== packageId || subscription.nextPackageAmount === null) {
        return null;
      }
      // Бууруулах: шилжих багцын жилийн үнэ, одоогийн багцаас хямд байх ёстой
      const amount = annualPrice !== null && annualPrice < subscription.basePrice ? annualPrice : null;
      return adjustHold(tx, {
        kind: "downgrade",
        pkg,
        organizationId,
        userId,
        held: subscription.nextPackageAmount,
        amount,
        unchanged: true,
        effectiveAt: subscription.expiresAt,
        save: (value) => tx.subscription.update({ where: { id }, data: { nextPackageAmount: value } }),
        cancel: () => tx.subscription.update({ where: { id }, data: { nextPackageId: null, nextPackageAmount: null } }),
      });
    });
  }
  return summary;
}

// Үнийн өөрчлөлтийг бүртгэнэ (transaction дотор)
export const recordPriceChange = (tx, { packageId, oldPrice, newPrice, userId }) =>
  tx.packagePriceChange.create({ data: { packageId, oldPrice, newPrice, createdById: userId } });

// Мэдээлээгүй өөрчлөлтүүдийг багцаар нэгтгэнэ: анхны хуучин үнэ → одоогийн үнэ. Буцаад анхны
// үнэдээ орсон, устгагдсан багцыг алгасна.
// Буцаах: { ids, packages: [{ id, name, oldPrice, newPrice, annualPrice, durationDays }] }
export async function pendingPriceNotices() {
  const [changes, settings] = await Promise.all([
    prisma.packagePriceChange.findMany({
      where: { notifiedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        packageId: true,
        oldPrice: true,
        package: { select: { name: true, basePrice: true, durationDays: true, status: true } },
      },
    }),
    annualPlanSettings(),
  ]);
  const packages = new Map();
  for (const change of changes) {
    if (!packages.has(change.packageId)) packages.set(change.packageId, change);
  }
  return {
    ids: changes.map((change) => change.id),
    packages: [...packages.values()]
      .filter(({ oldPrice, package: pkg }) => pkg.status !== "DELETED" && oldPrice !== pkg.basePrice)
      .map(({ packageId, oldPrice, package: pkg }) => ({
        id: packageId,
        name: pkg.name,
        oldPrice,
        newPrice: pkg.basePrice,
        durationDays: pkg.durationDays,
        annualPrice: annualTerms(pkg, settings)?.price ?? null,
      })),
  };
}

// Мэдээлээгүй бүх үнийн өөрчлөлтийг идэвхтэй байгууллагуудын админуудад нэг имэйлд багтааж илгээнэ.
// Буцаах: { packages, sent } (packages: мэдээлсэн багцууд, sent: илгээсэн имэйлийн тоо)
export async function notifyPriceChanges(actor) {
  const { ids, packages } = await pendingPriceNotices();
  if (!ids.length) return { packages: [], sent: 0 };
  // Давхар илгээхээс сэргийлж эхлээд тэмдэглэнэ
  await prisma.packagePriceChange.updateMany({ where: { id: { in: ids }, notifiedAt: null }, data: { notifiedAt: new Date() } });
  if (!packages.length) return { packages, sent: 0 };

  const lines = [
    "VerdecX системийн дараах багцын үнэ өөрчлөгдлөө:",
    ...packages.map(
      (pkg) =>
        `• "${pkg.name}": ${formatMoney(pkg.oldPrice)} → ${formatMoney(pkg.newPrice)}` +
        `${pkg.durationDays ? ` / ${pkg.durationDays} хоног` : ""}` +
        `${pkg.annualPrice ? ` (жилээр ${formatMoney(pkg.annualPrice)})` : ""}`,
    ),
    "Шинэ үнэ шинэ худалдан авалт, дараагийн сунгалтад үйлчилнэ. Идэвхтэй, төлбөр нь төлөгдсөн багцын хугацаанд нөлөөлөхгүй.",
    "Хүлээгдэж буй багц ахиулах, бууруулах захиалгын барьсан дүн шинэ үнээр дахин тооцогдсон бөгөөд дэлгэрэнгүйг хэтэвчний гүйлгээнээс харна уу.",
  ];
  const sent = await sendEach(await orgAdminEmails(), "VerdecX: Багцын үнэ өөрчлөгдлөө", {
    heading: "Багцын үнэ өөрчлөгдлөө",
    lines,
    action: appAction("Багц, төлбөр", "/organizations/billing"),
  });
  await logAudit({
    action: "package.price_notify",
    actor,
    organizationId: null,
    summary: `${packages.length} багцын үнийн өөрчлөлтийг байгууллагын админуудад мэдээлэв (${sent} имэйл)`,
    metadata: { packages: packages.map(({ id, name, oldPrice, newPrice }) => ({ id, name, oldPrice, newPrice })), sent },
  });
  return { packages, sent };
}

// Жилийн хөнгөлөлтийн хувь, хугацаа өөрчлөгдөхөд жилийн үнэ бүх багцад өөрчлөгдөх тул хүлээгдэж
// буй бүх ахиулах, бууруулах захиалгыг дахин тооцно. Буцаах: { adjusted, cancelled }
export async function repriceAllPendingOrders({ userId = null } = {}) {
  const [upgrades, downgrades] = await Promise.all([
    prisma.packageUpgrade.findMany({ where: { status: "PENDING" }, distinct: ["packageId"], select: { packageId: true } }),
    prisma.subscription.findMany({
      where: { status: "ACTIVE", nextPackageId: { not: null }, nextPackageAmount: { not: null } },
      distinct: ["nextPackageId"],
      select: { nextPackageId: true },
    }),
  ]);
  const packageIds = new Set([...upgrades.map((row) => row.packageId), ...downgrades.map((row) => row.nextPackageId)]);
  const total = { adjusted: 0, cancelled: 0 };
  for (const packageId of packageIds) {
    const result = await repricePendingOrders(packageId, { userId });
    total.adjusted += result.adjusted;
    total.cancelled += result.cancelled;
  }
  return total;
}
