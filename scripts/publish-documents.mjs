// src/content/<key>.md-ийн агуулгыг өгөгдлийн санд нийтэлнэ (файлын "<!-- version: ... -->" хувилбараар).
// Админ засварласан агуулга (ContentDocument) файлаас давуу тул шинэ файлыг deploy хийсний дараа ажиллуулна.
// Имэйл илгээхгүй.   npm run publish-documents -- terms privacy
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@prisma/client";

const VERSIONED = ["terms", "privacy"];
const keys = process.argv.slice(2).length ? process.argv.slice(2) : VERSIONED;
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

try {
  for (const key of keys) {
    const raw = await readFile(new URL(`../src/content/${key}.md`, import.meta.url), "utf8");
    const version = raw.match(/<!--\s*version:\s*([^\s]+)\s*-->/)?.[1] ?? null;
    const markdown = raw.replace(/<!--[\s\S]*?-->\s*/g, "");
    await prisma.contentDocument.upsert({
      where: { key },
      create: { key, markdown, version },
      update: { markdown, version },
    });
    if (VERSIONED.includes(key) && version) {
      await prisma.documentVersion.upsert({
        where: { key_version: { key, version } },
        create: { key, version, markdown },
        update: { markdown },
      });
    }
    console.log(`${key} → ${version ?? "(хувилбаргүй)"}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
