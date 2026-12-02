import { DOCUMENTS } from "@/lib/content";
import { requestInfo } from "@/lib/request-info";
import { logAudit } from "@/lib/audit/log";

// Нөхцөл, бодлогын зөвшөөрлийн бичлэг (src/lib/terms.js). Зөвшөөрөл шууд эсвэл төлбөр баталгаажихад
// (Subscription.pendingConsents → activateSubscription) хадгалагдана.

// Хэрэглэгчийн зөвшөөрөл: хүсэлтийн IP, user agent, огноотой. documents: [{ key, version }]
export async function consentEntries({ user, documents, context }) {
  const { ip, userAgent } = await requestInfo();
  const acceptedAt = new Date().toISOString();
  return documents.map(({ key, version }) => ({ key, version, userId: user.id, context, ip, userAgent, acceptedAt }));
}

// Зөвшөөрлүүдийг DocumentConsent-д хадгалж (давхардвал алгасна) аудитын логт тэмдэглэнэ.
// db: prisma эсвэл transaction. Устгагдсан хэрэглэгчийн зөвшөөрлийг алгасна.
export async function saveConsents(db, organizationId, entries) {
  if (!entries?.length) return;
  const users = await db.user.findMany({ where: { id: { in: [...new Set(entries.map((entry) => entry.userId))] } }, select: { id: true } });
  const valid = entries.filter((entry) => users.some((user) => user.id === entry.userId));
  if (!valid.length) return;
  await db.documentConsent.createMany({
    data: valid.map(({ key, version, userId, context, ip, userAgent, acceptedAt }) => ({
      organizationId,
      key,
      version,
      userId,
      context,
      ip,
      userAgent,
      createdAt: new Date(acceptedAt),
    })),
    skipDuplicates: true,
  });
  await logAudit({
    action: "profile.terms_accept",
    actor: { id: valid[0].userId },
    organizationId,
    summary: `${valid.map(({ key, version }) => `"${DOCUMENTS[key]?.title ?? key}" (${version})`).join(", ")}-ийг зөвшөөрөв`,
    metadata: { context: valid[0].context, documents: valid.map(({ key, version, acceptedAt }) => ({ key, version, acceptedAt })) },
  });
}
