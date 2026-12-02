import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit/log";
import { formatDate, formatMoney } from "@/lib/format";
import { annualPlanSettings } from "./annual-plan";
import { LOCKED_TRANSACTION, payFromHeld } from "./payments";
import { annualPeriod, annualTerms, renewalUpgradeQuote, upgradeQuote } from "./services";
import { activeSubscription, cancelPendingUpgrades, contractBlocks, releaseDowngrade } from "./subscriptions";
import { InsufficientFundsError, holdFunds, lockWallet } from "./wallet";

// Идэвхтэй багцын автомат сунгалт, жилийн багцын сар солигдох (тоо шинэчлэх), ахиулах,
// бууруулах захиалга.
//   Ахиулах: жилийн багцыг илүү үнэтэй багц руу. Үлдсэн сарын үнийн зөрүүг хэтэвчнээс барьж,
//            одоогийн сар дуусахад хэрэгжүүлнэ. Сүүлийн сард зөвхөн автомат сунгалт асаалттай бол:
//            ахисан багцын жилийн үнийг бүтнээр барьж, жилийн хугацаа дуусахад тэр багцаар сунгана
//            (renewal захиалга, renewExpiredSubscription хэрэгжүүлнэ).
//   Бууруулах: хямд багцын жилийн үнийг хэтэвчнээс барьж (nextPackageAmount), жилийн хугацаа
//              дуусахад тэр багц руу жилээр сунгана (nextPackageId). Захиалга цуцлагдвал барьсныг буцаана.
// Нэг удаад нэг л захиалга (ахиулах эсвэл бууруулах) хүлээгдэнэ.

export class PlanChangeError extends Error {}

const packageWithItems = (db, id) =>
  db.package.findFirst({ where: { id, status: "ACTIVE" }, include: { items: true } });

const pendingUpgrade = (db, subscriptionId) =>
  db.packageUpgrade.findFirst({ where: { subscriptionId, status: "PENDING" }, include: { package: { select: { name: true } } } });

// ---- Жилийн багцын сар солигдох ----

// Жилийн багцын сар дууссан бол: хүлээгдэж буй ахиулах захиалгыг хэрэгжүүлж, үйлчилгээний
// тоог шинэчилнэ (ашиглаагүй тоо шилжихгүй). Хугацаа нь дууссан багцыг renewExpiredSubscription
// шийднэ. Буцаах: { rolled, upgraded } эсвэл null
export async function rollAnnualPeriod(organizationId) {
  const now = new Date();
  const candidate = await prisma.subscription.findFirst({
    where: { organizationId, status: "ACTIVE", annual: true, expiresAt: { gt: now } },
    select: { id: true, startsAt: true, expiresAt: true, durationDays: true, periodDays: true, periodStartsAt: true, annual: true },
  });
  const period = annualPeriod(candidate, now);
  if (!period || (candidate.periodStartsAt && candidate.periodStartsAt >= period.start)) return null;

  const result = await prisma.$transaction(async (tx) => {
    await lockWallet(tx, organizationId);
    const subscription = await tx.subscription.findUnique({ where: { id: candidate.id } });
    // Зэрэг ирсэн хүсэлт аль хэдийн шилжүүлсэн байж болно
    if (subscription.status !== "ACTIVE" || (subscription.periodStartsAt && subscription.periodStartsAt >= period.start)) {
      return null;
    }

    let upgraded = null;
    const upgrade = await tx.packageUpgrade.findFirst({
      // Сунгалтаар хэрэгжих (renewal) захиалгыг renewExpiredSubscription шийднэ
      where: { subscriptionId: subscription.id, status: "PENDING", renewal: false, effectiveAt: { lte: now } },
    });
    if (upgrade) {
      const pkg = await tx.package.findUnique({ where: { id: upgrade.packageId }, include: { items: true } });
      await tx.subscriptionItem.deleteMany({ where: { subscriptionId: subscription.id } });
      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          packageId: pkg.id,
          packageName: pkg.name,
          // Дараагийн сунгалт ахисан багцын жилийн үнээр
          basePrice: upgrade.annualPrice,
          periodDays: pkg.durationDays ?? subscription.periodDays,
          items: { create: pkg.items.map(({ service, quota, unitPrice }) => ({ service, quota, unitPrice })) },
        },
      });
      await payFromHeld(tx, { organizationId, subscriptionId: subscription.id, amount: upgrade.amount, createdById: upgrade.createdById });
      await tx.packageUpgrade.update({ where: { id: upgrade.id }, data: { status: "APPLIED", appliedAt: now } });
      upgraded = { from: subscription.packageName, to: pkg.name, amount: upgrade.amount, subscriptionId: subscription.id };
    } else {
      // Шинэ сард тоо шинээр эхэлнэ
      await tx.subscriptionItem.updateMany({ where: { subscriptionId: subscription.id }, data: { used: 0 } });
    }
    await tx.subscription.update({ where: { id: subscription.id }, data: { periodStartsAt: period.start } });
    return { rolled: true, upgraded };
  }, LOCKED_TRANSACTION);

  if (result?.upgraded) {
    const { from, to, amount, subscriptionId } = result.upgraded;
    await logAudit({
      action: "billing.upgrade_applied",
      organizationId,
      entity: { type: "Subscription", id: subscriptionId },
      summary: `"${from}" багцыг "${to}" болгон ахиулав (барьсан ${formatMoney(amount)})`,
    });
  }
  return result;
}

// ---- Автомат сунгалт ----

// Зогсоовол хүлээгдэж буй бууруулах, сунгалтаар хэрэгжих ахиулах захиалга цуцлагдана (аль
// аль нь сунгалт тул). Ахиулах захиалгын барьсан дүн хэтэвчинд буцна.
// Буцаах: { subscription, cancelledUpgrade }
export async function setSubscriptionAutoRenew({ organizationId, autoRenew, userId = null }) {
  const subscription = await activeSubscription(organizationId);
  if (!subscription) throw new PlanChangeError("Идэвхтэй багц байхгүй байна");
  if (!subscription.expiresAt) throw new PlanChangeError("Хугацаагүй багц сунгагдахгүй");
  return prisma.$transaction(async (tx) => {
    await lockWallet(tx, organizationId);
    let cancelledUpgrade = 0;
    if (!autoRenew) {
      const renewalUpgrade = await tx.packageUpgrade.findFirst({
        where: { subscriptionId: subscription.id, status: "PENDING", renewal: true },
      });
      if (renewalUpgrade) {
        cancelledUpgrade = await cancelPendingUpgrades(
          tx,
          organizationId,
          "Автомат сунгалт зогссон тул багц ахиулах захиалгыг цуцалж барьсныг буцаав",
          { userId, subscriptionId: subscription.id },
        );
      }
    }
    let cancelledDowngrade = 0;
    if (!autoRenew) {
      const current = await tx.subscription.findUnique({ where: { id: subscription.id } });
      cancelledDowngrade = await releaseDowngrade(tx, current, "Автомат сунгалт зогссон тул бууруулах захиалгыг цуцалж барьсныг буцаав", {
        userId,
      });
    }
    const updated = await tx.subscription.update({ where: { id: subscription.id }, data: { autoRenew } });
    return { subscription: updated, cancelledUpgrade, cancelledDowngrade };
  }, LOCKED_TRANSACTION);
}

// ---- Ахиулах, бууруулах боломжтой багцууд ----

// Жилийн багцаас ахиулах (илүү үнэтэй), бууруулах (хямд) боломжтой багцууд. Сүүлийн сард
// ахиулах нь зөвхөн автомат сунгалттай үед, сунгалтаар хэрэгжинэ (renewal: true).
// Буцаах: { upgrades: [{ id, name, annualPrice, amount, effectiveAt, months, renewal }], downgrades: [{ id, name, annualPrice }] }
export async function planChangeOptions(organizationId, subscription) {
  if (!subscription?.annual) return { upgrades: [], downgrades: [] };
  const [settings, organization, packages] = await Promise.all([
    annualPlanSettings(),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { contractSigned: true } }),
    prisma.package.findMany({
      where: { status: "ACTIVE", id: { not: subscription.packageId ?? "" } },
      orderBy: { basePrice: "asc" },
      select: { id: true, name: true, basePrice: true, durationDays: true, contractRequired: true },
    }),
  ]);
  const upgrades = [];
  const downgrades = [];
  for (const pkg of packages) {
    const terms = annualTerms(pkg, settings);
    if (!terms || contractBlocks(pkg, organization)) continue;
    if (terms.price > subscription.basePrice) {
      const quote = upgradeQuote(subscription, terms.price) ?? renewalUpgradeQuote(subscription, terms.price);
      if (quote) upgrades.push({ id: pkg.id, name: pkg.name, annualPrice: terms.price, renewal: false, ...quote });
    } else if (terms.price < subscription.basePrice) {
      downgrades.push({ id: pkg.id, name: pkg.name, annualPrice: terms.price });
    }
  }
  return { upgrades, downgrades };
}

// Захиалгын дүнг хэтэвчнээс барина. Үлдэгдэл хүрэлцэхгүй бол хэрэглэгчид ойлгомжтой алдаа.
// action: "Ахиулахад" | "Бууруулахад"
async function holdForOrder(tx, { organizationId, amount, description, userId }, action) {
  try {
    await holdFunds(tx, { organizationId, amount, description, userId });
  } catch (error) {
    if (error instanceof InsufficientFundsError) {
      throw new PlanChangeError(`Хэтэвчний үлдэгдэл хүрэлцэхгүй байна. ${action} ${formatMoney(amount)} шаардлагатай.`);
    }
    throw error;
  }
}

async function annualSubscriptionOrError(organizationId) {
  const subscription = await activeSubscription(organizationId);
  if (!subscription?.annual) throw new PlanChangeError("Зөвхөн жилээр авсан багцыг ахиулах, бууруулах боломжтой");
  return subscription;
}

// ---- Ахиулах ----

export async function orderUpgrade({ organizationId, userId, packageId }) {
  const subscription = await annualSubscriptionOrError(organizationId);
  const option = (await planChangeOptions(organizationId, subscription)).upgrades.find((item) => item.id === packageId);
  if (!option) throw new PlanChangeError("Энэ багц руу ахиулах боломжгүй");

  return prisma.$transaction(async (tx) => {
    await lockWallet(tx, organizationId);
    const current = await tx.subscription.findUnique({ where: { id: subscription.id } });
    if (current.status !== "ACTIVE") throw new PlanChangeError("Идэвхтэй багц байхгүй байна");
    if (await pendingUpgrade(tx, current.id)) throw new PlanChangeError("Ахиулах захиалга аль хэдийн байна");
    if (current.nextPackageId) throw new PlanChangeError("Бууруулах захиалга байна. Эхлээд түүнийг цуцална уу.");
    if (option.renewal && !current.autoRenew) {
      throw new PlanChangeError("Сүүлийн сард багц ахиулахын тулд автомат сунгалт идэвхтэй байх шаардлагатай");
    }
    await holdForOrder(
      tx,
      {
        organizationId,
        amount: option.amount,
        description: option.renewal
          ? `"${option.name}" багцаар жилээр сунгах (ахиулах) захиалга (${formatDate(option.effectiveAt)}-нд хэрэгжинэ)`
          : `"${option.name}" багц руу ахиулах захиалга (${formatDate(option.effectiveAt)}-нд хэрэгжинэ)`,
        userId,
      },
      "Ахиулахад",
    );
    return tx.packageUpgrade.create({
      data: {
        organizationId,
        subscriptionId: current.id,
        packageId,
        annualPrice: option.annualPrice,
        amount: option.amount,
        effectiveAt: option.effectiveAt,
        renewal: option.renewal,
        createdById: userId,
      },
      include: { package: { select: { name: true } } },
    });
  }, LOCKED_TRANSACTION);
}

export async function cancelUpgrade({ organizationId, userId }) {
  const subscription = await activeSubscription(organizationId);
  if (!subscription) throw new PlanChangeError("Идэвхтэй багц байхгүй байна");
  const count = await prisma.$transaction(async (tx) => {
    await lockWallet(tx, organizationId);
    return cancelPendingUpgrades(tx, organizationId, "Багц ахиулах захиалгыг цуцалж барьсныг буцаав", {
      userId,
      subscriptionId: subscription.id,
    });
  }, LOCKED_TRANSACTION);
  if (!count) throw new PlanChangeError("Ахиулах захиалга байхгүй байна");
  return count;
}

// ---- Бууруулах ----

// Хямд багцын жилийн үнийг хэтэвчнээс барьж, жилийн хугацаа дуусахад тэр багц руу жилээр сунгана.
// Сунгалт тул автомат сунгалтыг асаана. Буцаах: { id, name, annualPrice, amount, effectiveAt }
export async function orderDowngrade({ organizationId, packageId, userId = null }) {
  const subscription = await annualSubscriptionOrError(organizationId);
  const option = (await planChangeOptions(organizationId, subscription)).downgrades.find((item) => item.id === packageId);
  if (!option) throw new PlanChangeError("Энэ багц руу бууруулах боломжгүй");

  return prisma.$transaction(async (tx) => {
    await lockWallet(tx, organizationId);
    const current = await tx.subscription.findUnique({ where: { id: subscription.id } });
    if (current.status !== "ACTIVE") throw new PlanChangeError("Идэвхтэй багц байхгүй байна");
    if (await pendingUpgrade(tx, current.id)) throw new PlanChangeError("Ахиулах захиалга байна. Эхлээд түүнийг цуцална уу.");
    if (current.nextPackageId) throw new PlanChangeError("Бууруулах захиалга аль хэдийн байна");
    await holdForOrder(
      tx,
      {
        organizationId,
        amount: option.annualPrice,
        description: `"${option.name}" багц руу жилээр бууруулах захиалга (${formatDate(current.expiresAt)}-нд хэрэгжинэ)`,
        userId,
      },
      "Бууруулахад",
    );
    await tx.subscription.update({
      where: { id: current.id },
      data: { nextPackageId: packageId, nextPackageAmount: option.annualPrice, autoRenew: true },
    });
    return { ...option, amount: option.annualPrice, effectiveAt: current.expiresAt };
  }, LOCKED_TRANSACTION);
}

// Бууруулах захиалгыг цуцалж барьсан дүнг буцаана. Буцаах: буцаасан дүн
export async function cancelDowngrade({ organizationId, userId = null }) {
  const subscription = await activeSubscription(organizationId);
  if (!subscription?.nextPackageId) throw new PlanChangeError("Бууруулах захиалга байхгүй байна");
  return prisma.$transaction(async (tx) => {
    await lockWallet(tx, organizationId);
    const current = await tx.subscription.findUnique({ where: { id: subscription.id } });
    return releaseDowngrade(tx, current, "Багц бууруулах захиалгыг цуцалж барьсныг буцаав", { userId });
  }, LOCKED_TRANSACTION);
}

// Хуудсанд: идэвхтэй багцын хүлээгдэж буй захиалгууд
export async function pendingPlanChanges(subscription) {
  if (!subscription) return { upgrade: null, downgrade: null };
  const [upgrade, next] = await Promise.all([
    pendingUpgrade(prisma, subscription.id),
    subscription.nextPackageId ? packageWithItems(prisma, subscription.nextPackageId) : null,
  ]);
  return {
    upgrade: upgrade && {
      packageName: upgrade.package.name,
      amount: upgrade.amount,
      effectiveAt: upgrade.effectiveAt,
      renewal: upgrade.renewal,
    },
    downgrade: next && {
      packageName: next.name,
      effectiveAt: subscription.expiresAt,
      // Барьсан дүн (хуучин захиалгад null: сунгах үед үлдэгдлээс суутгана)
      amount: subscription.nextPackageAmount ?? null,
    },
  };
}
