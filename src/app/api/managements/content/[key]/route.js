import { after } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { notFound, parseBody } from "@/lib/api";
import { requireAdminApi } from "@/lib/session";
import { DOCUMENTS, newVersion, readDocument } from "@/lib/content";
import { notifyDocumentVersion } from "@/lib/document-notify";
import { logAudit } from "@/lib/audit/log";

const schema = z.object({
  markdown: z.string().trim().min(1, { error: "Агуулга хоосон байж болохгүй" }).max(200000, { error: "Агуулга хэт урт байна" }),
  // Нөхцөл, бодлогод: true бол байгууллагын админуудад имэйлээр илгээж, шинэ хувилбар болгоно
  // (байгууллагууд дахин зөвшөөрнө). false бол одоогийн хувилбарын агуулгыг засна.
  notify: z.boolean().optional().default(false),
});

// Баримтын агуулгыг хадгална (системийн админ). Хадгалмагц нийтийн хуудсанд шууд харагдана.
export async function PUT(request, ctx) {
  const { error, session } = await requireAdminApi();
  if (error) return error;

  const { key } = await ctx.params;
  const document = DOCUMENTS[key];
  if (!document) return notFound("Баримт олдсонгүй");

  const { data, error: invalid } = await parseBody(request, schema);
  if (invalid) return invalid;

  const current = await readDocument(key);
  const publish = Boolean(document.versioned && data.notify);
  const version = publish ? newVersion() : current.version;
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.contentDocument.upsert({
      where: { key },
      create: { key, markdown: data.markdown, version, updatedById: session.user.id },
      update: { markdown: data.markdown, version, updatedById: session.user.id },
    });
    if (!document.versioned || !version) return;
    // Шинэ хувилбар эсвэл одоогийн хувилбарын засвар (зөвшөөрсөн хувилбарын PDF-д ашиглана)
    await tx.documentVersion.upsert({
      where: { key_version: { key, version } },
      create: {
        key,
        version,
        markdown: data.markdown,
        publishedById: session.user.id,
        notifiedAt: publish ? now : null,
      },
      update: { markdown: data.markdown },
    });
  });
  if (publish) after(() => notifyDocumentVersion(key, version));

  await logAudit({
    action: "settings.content",
    actor: session.user,
    organizationId: null,
    summary: publish
      ? `"${document.title}"-ийн шинэ хувилбар ${version}-ийг нийтэлж байгууллагын админуудад илгээв`
      : `"${document.title}"-ийг засав${version ? ` (хувилбар ${version} хэвээр)` : ""}`,
    metadata: { key, version, previousVersion: current.version, notify: publish },
  });
  return Response.json({
    message: publish
      ? `Шинэ хувилбар ${version} нийтлэгдлээ. Байгууллагын админуудад имэйл илгээж байна; байгууллагууд дахин зөвшөөрнө.`
      : "Хадгалагдлаа",
  });
}
