import { prisma } from "@/lib/prisma";
import { renderMessage, sendMail } from "@/lib/mail";

// Системийн админууд (role: ADMIN) болон байгууллагын админуудад (ORG_ADMIN) имэйлээр мэдэгдэл илгээх

export const appUrl = () => (process.env.AUTH_URL ?? "").replace(/\/$/, "");

// Апп-ын хуудас руу орох товч (AUTH_URL тохируулаагүй бол товчгүй)
export const appAction = (label, path) => (appUrl() ? { label, url: `${appUrl()}${path}` } : null);

// Идэвхтэй системийн админуудын имэйл
async function adminEmails() {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", status: "ACTIVE" },
    select: { email: true },
  });
  return admins.map((admin) => admin.email);
}

// Хүн бүрт тусад нь илгээнэ (бие биенийхээ хаягийг харахгүй). message: renderMessage-ийн оролт.
// Буцаах: амжилттай илгээсэн тоо
export async function sendEach(emails, subject, message) {
  const rendered = renderMessage(message);
  const results = await Promise.allSettled(emails.map((to) => sendMail({ to, subject, ...rendered })));
  return results.filter((result) => result.status === "fulfilled").length;
}

export const sendToAdmins = async (subject, message) => sendEach(await adminEmails(), subject, message);

// Идэвхтэй байгууллагын админуудын (ORG_ADMIN) имэйл. organizationId өгвөл тухайн байгууллагынх,
// эс бөгөөс идэвхтэй бүх байгууллагынх.
export async function orgAdminEmails(organizationId = null) {
  const admins = await prisma.user.findMany({
    where: {
      role: "ORG_ADMIN",
      status: "ACTIVE",
      ...(organizationId ? { organizationId } : { organization: { status: "ACTIVE" } }),
    },
    select: { email: true },
  });
  return admins.map((admin) => admin.email);
}
