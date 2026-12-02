import { prisma } from "@/lib/prisma";
import { DOCUMENTS, VERSIONED_KEYS, readDocument } from "@/lib/content";
import { activeSubscription } from "@/lib/billing/subscriptions";
import { consentEntries, saveConsents } from "@/lib/consents";

// Үйлчилгээний нөхцөл, нууцлалын бодлогын хувилбартай зөвшөөрөл. Байгууллага баримт бүрийн
// одоогийн хувилбарыг (ContentDocument.version) зөвшөөрсөн эсэхийг DocumentConsent-оор шалгана.
//  - Багц худалдан авах, идэвхжүүлэх, сунгах, ахиулах, бууруулах, автомат сунгалт сэргээхэд тухайн
//    багцын үйлчилгээнд хамаарах баримтыг (DOCUMENTS[key].services) зөвшөөрөөгүй бол эхлээд
//    зөвшөөрүүлнэ (consentGate). Зөвшөөрөхдөө гарын үсгийн талбартай PDF-ийг татаж болно.
//  - Админ шинэ хувилбар илгээвэл байгууллагууд дахин зөвшөөрнө: нэвтрэхэд TermsGate-ээр.
//  - Багц худалдан аваагүй (зөвхөн үнэгүй туршилтын) байгууллагад нэвтрэх бүрт уншуулахаар харуулна.

// Буцах статус: зөвшөөрөл дутуу (client ConsentPanel харуулж, зөвшөөрлийн хамт дахин илгээнэ)
export const CONSENT_REQUIRED_STATUS = 428;

// Багцын үйлчилгээнүүдэд хамаарах зөвшөөрөл шаардах баримтын түлхүүрүүд
export const requiredDocumentKeys = (services) =>
  VERSIONED_KEYS.filter((key) => {
    const scope = DOCUMENTS[key].services;
    return !scope || scope.some((service) => services.includes(service));
  });

// Баримтын одоогийн хувилбарууд: [{ key, title, version, markdown }]
export const currentDocuments = (keys = VERSIONED_KEYS) =>
  Promise.all(
    keys.map(async (key) => {
      const { markdown, version } = await readDocument(key);
      return { key, title: DOCUMENTS[key].title, version, markdown };
    }),
  );

// Байгууллагын зөвшөөрөөгүй (одоогийн хувилбар) баримтууд
export async function missingConsents(organizationId, keys = VERSIONED_KEYS) {
  if (!keys.length) return [];
  const [documents, consents] = await Promise.all([
    currentDocuments(keys),
    prisma.documentConsent.findMany({ where: { organizationId, key: { in: keys } }, select: { key: true, version: true } }),
  ]);
  return documents.filter((document) => !consents.some((c) => c.key === document.key && c.version === document.version));
}

async function packageServices(packageId) {
  const items = await prisma.packageItem.findMany({ where: { packageId }, select: { service: true } });
  return items.map((item) => item.service);
}

// Зөвшөөрлийг шууд бүртгэнэ (давхардвал алгасна) ба аудитын логт хувилбартай нь тэмдэглэнэ.
// documents: [{ key, version }]
export async function recordConsents({ organizationId, user, documents, context }) {
  await saveConsents(prisma, organizationId, await consentEntries({ user, documents, context }));
}

// Багцын үйлдлийн өмнөх шалгалт. accepted: хүсэлтээр ирсэн [{ key, version }] (хэрэглэгч ConsentPanel-д
// зөвшөөрсөн). Дутуу баримтыг бүгдийг нь одоогийн хувилбараар зөвшөөрсөн бол үйлдлийн дараа бүртгэнэ.
// Буцаах: { response } (428, зөвшөөрөл шаардлагатай) эсвэл { record(), defer(subscriptionId) }:
//   record: үйлдэл амжилттай болсны дараа шууд бүртгэнэ
//   defer:  төлбөр хүлээж буй худалдан авалтад багц идэвхжихэд (төлбөр баталгаажихад) бүртгэнэ
// services өгвөл (идэвхтэй багцын үйлчилгээ) packageId-ийн оронд түүгээр шалгана.
export async function consentGate({ organizationId, packageId, services, accepted = [], user, context }) {
  const keys = requiredDocumentKeys(services ?? (await packageServices(packageId)));
  const missing = await missingConsents(organizationId, keys);
  const pending = missing.filter((document) => !accepted.some((a) => a.key === document.key && a.version === document.version));
  if (pending.length) {
    return {
      response: Response.json(
        {
          error: "Үргэлжлүүлэхийн өмнө үйлчилгээний нөхцөлтэй танилцаж зөвшөөрнө үү",
          consentRequired: missing.map(({ key, title, version, markdown }) => ({ key, title, version, markdown })),
        },
        { status: CONSENT_REQUIRED_STATUS },
      ),
    };
  }
  return {
    record: () => recordConsents({ organizationId, user, documents: missing, context }),
    defer: async (subscriptionId) => {
      if (!missing.length) return;
      const pendingConsents = await consentEntries({ user, documents: missing, context });
      const { count } = await prisma.subscription.updateMany({
        where: { id: subscriptionId, status: "PENDING" },
        data: { pendingConsents },
      });
      // Энэ хооронд төлбөр баталгаажиж идэвхжсэн бол шууд бүртгэнэ
      if (!count) await saveConsents(prisma, organizationId, pendingConsents);
    },
  };
}

// Байгууллага туршилтын бус (гэрээ шаардах эсвэл төлбөртэй) багц идэвхжүүлж байсан эсэх
export async function hasPurchasedPackage(organizationId) {
  const subscription = await prisma.subscription.findFirst({
    where: {
      organizationId,
      startsAt: { not: null },
      OR: [{ basePrice: { gt: 0 } }, { package: { contractRequired: true } }],
    },
    select: { id: true },
  });
  return Boolean(subscription);
}

// Нэвтэрсэн хэрэглэгчид харуулах нөхцөл. Идэвхтэй багцын үйлчилгээнд хамаарах баримтуудаас
// байгууллагын зөвшөөрөөгүй (шинэ хувилбар) нь байвал харуулна.
// Буцаах: null эсвэл { mode: "view" | "accept", documents: [{ key, title, version, markdown }] }
export async function termsPrompt(user) {
  if (user.role === "ADMIN" || !user.organizationId) return null;
  const subscription = await activeSubscription(user.organizationId);
  const services = subscription?.items.map((item) => item.service) ?? [];
  const documents = await missingConsents(user.organizationId, requiredDocumentKeys(services));
  if (!documents.length) return null;
  const mode = (await hasPurchasedPackage(user.organizationId)) ? "accept" : "view";
  return { mode, documents };
}
