import { prisma } from "@/lib/prisma";
import { renderMessage, sendMail } from "@/lib/mail";

// Системийн админуудад (role: ADMIN) имэйлээр мэдэгдэл илгээх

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

// Админ бүрт тусад нь илгээнэ (бие биенийхээ хаягийг харахгүй). Буцаах: илгээсэн тоо
export async function sendToAdmins(subject, message) {
  const emails = await adminEmails();
  const results = await Promise.allSettled(emails.map((to) => sendMail({ to, subject, ...renderMessage(message) })));
  return results.filter((result) => result.status === "fulfilled").length;
}
