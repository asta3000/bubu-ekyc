import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";

// Системд харуулах баримтууд. Агуулгыг админ /managements/content-оос засаж өгөгдлийн санд
// (ContentDocument) хадгална. Хэзээ ч засаагүй бол src/content/<file>-ийн анхны агуулгыг
// харуулна (Vercel-д серверт хүрэхийн тулд next.config.mjs-ийн outputFileTracingIncludes-д бүртгэсэн).
//   versioned: байгууллагын зөвшөөрөлд хамаарах. Админ хадгалахдаа байгууллагын админуудад
//              илгээвэл шинэ хувилбар болж, дахин зөвшөөрүүлнэ (src/lib/terms.js).
//   services:  зөвшөөрөл шаардах багцын үйлчилгээ (src/lib/billing/services.js). null бол бүх багцад.
//              Шинэ үйлчилгээний нөхцөл нэмэхдээ энд services-тэй шинэ баримт бүртгэнэ.
//   path:      нийтийн хуудас (null бол нийтэд харагдахгүй, жишээ нь гэрээний загвар)
//   template:  {{...}} орлуулах талбартай загвар (src/lib/contract.js)
export const DOCUMENTS = {
  terms: {
    file: "terms.md",
    title: "Хориг тулгах үйлчилгээний нөхцөл",
    path: "/terms",
    versioned: true,
    services: ["SANCTION_SCREENING"],
  },
  privacy: {
    file: "privacy.md",
    title: "Нууцлал ба мэдээллийн аюулгүй байдлын бодлого",
    path: "/privacy",
    versioned: true,
    services: null,
  },
  guide: { file: "guide.md", title: "Гарын авлага", path: "/guide", versioned: false },
  contract: { file: "contract.md", title: "Үйлчилгээний гэрээ", path: null, versioned: false, template: true },
};

export const DOCUMENT_KEYS = Object.keys(DOCUMENTS);

// Зөвшөөрөл шаардах баримтууд (дарааллаар нь харуулна)
export const VERSIONED_KEYS = DOCUMENT_KEYS.filter((key) => DOCUMENTS[key].versioned);

// Файлын анхны агуулга: эхний "<!-- version: ... -->" мөрөөс хувилбар, бусад сэтгэгдлийг хасна
async function readDefault(key) {
  const raw = await readFile(path.join(process.cwd(), "src/content", DOCUMENTS[key].file), "utf8");
  const version = raw.match(/<!--\s*version:\s*([^\s]+)\s*-->/)?.[1] ?? null;
  return { markdown: raw.replace(/<!--[\s\S]*?-->\s*/g, ""), version };
}

// Буцаах: { markdown, version, updatedAt } (updatedAt: засаагүй бол null)
export async function readDocument(key) {
  const row = await prisma.contentDocument.findUnique({
    where: { key },
    select: { markdown: true, version: true, updatedAt: true },
  });
  if (row) return row;
  return { ...(await readDefault(key)), updatedAt: null };
}

// Баримтын тодорхой хувилбарын агуулга (зөвшөөрсөн хувилбарын PDF). Хувилбарын бичлэг байхгүй
// (анхны файл, хувилбаржуулахаас өмнөх) бол одоогийн хувилбартай таарвал түүнийг буцаана.
// Буцаах: { markdown, version } эсвэл null
export async function readDocumentVersion(key, version) {
  const row = await prisma.documentVersion.findUnique({
    where: { key_version: { key, version } },
    select: { markdown: true, version: true },
  });
  if (row) return row;
  const current = await readDocument(key);
  return current.version === version ? { markdown: current.markdown, version } : null;
}

// Нөхцөл, бодлогын хувилбарын түүх (шинэ нь эхэндээ)
export const documentVersions = (key) =>
  prisma.documentVersion.findMany({
    where: { key },
    orderBy: { createdAt: "desc" },
    select: { version: true, notifiedAt: true, notifiedCount: true, createdAt: true },
  });

// Шинэ хувилбарын тэмдэг: хадгалсан огноо, цаг (Улаанбаатарын цагаар), жишээ нь 2026-11-21.1430
export const newVersion = (now = new Date()) =>
  new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace("T", ".").replace(":", "");
