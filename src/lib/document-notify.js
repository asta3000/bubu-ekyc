import { prisma } from "@/lib/prisma";
import { appAction, orgAdminEmails, sendEach } from "@/lib/admin-notify";
import { DOCUMENTS } from "@/lib/content";

// Нөхцөл, бодлогын шинэ хувилбарыг идэвхтэй байгууллагуудын админуудад (ORG_ADMIN) имэйлээр
// мэдэгдэнэ. Илгээсэн тоог DocumentVersion-д тэмдэглэнэ. Буцаах: амжилттай илгээсэн тоо
export async function notifyDocumentVersion(key, version) {
  const document = DOCUMENTS[key];
  const sent = await sendEach(await orgAdminEmails(), `VerdecX: ${document.title} шинэчлэгдлээ`, {
    heading: `${document.title} шинэчлэгдлээ`,
    lines: [
      `VerdecX системийн "${document.title}"-ийн шинэ хувилбар (${version}) нийтлэгдлээ.`,
      "Системд нэвтэрч шинэ хувилбартай танилцаж, байгууллагынхаа нэрийн өмнөөс зөвшөөрнө үү. Багц худалдан авах, идэвхжүүлэх, сунгахад шинэ хувилбарыг зөвшөөрсөн байх шаардлагатай.",
      "Зөвшөөрөхдөө гарын үсгийн талбартай PDF хувилбарыг татаж авах боломжтой.",
    ],
    action: appAction("Шинэ хувилбартай танилцах", document.path),
  });
  await prisma.documentVersion.update({ where: { key_version: { key, version } }, data: { notifiedCount: sent } });
  return sent;
}
