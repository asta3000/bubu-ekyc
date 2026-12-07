import { prisma } from "@/lib/prisma";
import { DEFAULT_MATCHING, MATCHING_KEYS } from "./config";

const SETTINGS_ID = "matching";

// Тулгалтад ашигласан тохиргооны эх үүсвэр (Screening.matchingSource)
export const MATCHING_SOURCES = { SYSTEM: "SYSTEM", ORGANIZATION: "ORGANIZATION" };
export const MATCHING_SOURCE_LABELS = { SYSTEM: "системийн тохиргоо", ORGANIZATION: "байгууллагын өөрийн тохиргоо" };

// Системийн онооны тохиргоо: админы хадгалсан утгууд анхны утгууд дээр давхарлагдана
export async function getMatchingConfig() {
  const row = await prisma.matchingSetting.findUnique({ where: { id: SETTINGS_ID } });
  return { ...DEFAULT_MATCHING, ...(row?.config ?? {}) };
}

export const saveMatchingConfig = (config, userId) =>
  prisma.matchingSetting.upsert({
    where: { id: SETTINGS_ID },
    update: { config, updatedById: userId },
    create: { id: SETTINGS_ID, config, updatedById: userId },
  });

// Анхны утгад буцаана
export const resetMatchingConfig = () => prisma.matchingSetting.deleteMany({ where: { id: SETTINGS_ID } });

// Байгууллагын удирдах утгууд (утгагүй үгс системийнх хэвээр: индекс түүнээс хамаарна)
export const pickMatchingValues = (config) => Object.fromEntries(MATCHING_KEYS.map((key) => [key, config[key]]));

// Байгууллагын онооны тохиргоо. own: байгууллагын хадгалсан утгууд (хадгалаагүй бол системийнхээс
// хуулна), system: системийн тохиргоо. Буцаах: { useOwn, own, system, updatedAt }
export async function getOrganizationMatching(organizationId) {
  const [system, row] = await Promise.all([
    getMatchingConfig(),
    prisma.organizationMatchingSetting.findUnique({ where: { organizationId } }),
  ]);
  return {
    useOwn: Boolean(row?.useOwn),
    own: { ...pickMatchingValues(system), ...(row?.config ?? {}) },
    system,
    updatedAt: row?.updatedAt ?? null,
  };
}

// Байгууллага өөрийнхийгөө (useOwn) сонгосон бол хадгалсан утгууд нь, эс бөгөөс системийн утгууд
// хадгалагдана. Системийнх рүү буцахад өөрийн утгууд устахгүй (идэвхгүй хэвээр).
// config өгөөгүй бол (системийнх рүү буцах) хадгалсан утгууд хэвээр. Prisma upsert бичлэг байсан ч
// create-ийг шалгадаг тул шинээр үүсгэх утгыг (initialConfig) үргэлж өгнө.
export const saveOrganizationMatching = (organizationId, { useOwn, config, initialConfig }, userId) =>
  prisma.organizationMatchingSetting.upsert({
    where: { organizationId },
    create: { organizationId, useOwn, config: config ?? initialConfig, updatedById: userId },
    update: { useOwn, ...(config && { config }), updatedById: userId },
  });

// Тулгалтад ашиглах тохиргоо. Байгууллага өөрийнхийгөө сонгосон бол түүний утгууд (утгагүй үгс
// системийнх), эс бөгөөс системийнх. Буцаах: { config, source }
export async function resolveMatchingConfig(organizationId) {
  if (!organizationId) return { config: await getMatchingConfig(), source: MATCHING_SOURCES.SYSTEM };
  const { useOwn, own, system } = await getOrganizationMatching(organizationId);
  return useOwn
    ? { config: { ...system, ...own }, source: MATCHING_SOURCES.ORGANIZATION }
    : { config: system, source: MATCHING_SOURCES.SYSTEM };
}
