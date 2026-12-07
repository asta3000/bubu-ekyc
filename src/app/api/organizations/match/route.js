import { prisma } from "@/lib/prisma";
import { fieldError, parseBody } from "@/lib/api";
import { allowedSources, lockedSourcesError } from "@/lib/billing/addons";
import { UsageError, attachUsage, consumeService, refundUsage, usageErrorResponse } from "@/lib/billing/usage";
import { requireOrganizationApi } from "@/lib/organization-access";
import { findMatches, withEntryDetails } from "@/lib/screening/matcher";
import { MATCHING_SOURCE_LABELS, effectiveThreshold, pickMatchingValues, resolveMatchingConfig } from "@/lib/screening/matching-settings";
import { matchRequestSchema } from "@/lib/validations";
import { logAudit } from "@/lib/audit/log";

// Хүйтэн эхлэлд хоригийн бүх бичлэгийг санах ойд ачаална
export const maxDuration = 60;

// Харилцагчийг хоригийн жагсаалттай тулгаж, үр дүнг түүхэнд хадгална.
// Багцын тоо (эсвэл задгай үнээр хэтэвч)-оос нэг удаа хасна.
export async function POST(request) {
  const { error, session, organization } = await requireOrganizationApi();
  if (error) return error;

  const { data, error: invalid } = await parseBody(request, matchRequestSchema);
  if (invalid) return invalid;
  const { payOverage, ...query } = data;

  // Өөрийн жагсаалт зөвхөн байгууллагын хэрэглэгчийн тулгалтад (системийн админд биш)
  const customOrganizationId = session.user.role === "ADMIN" ? null : organization.id;
  if (!customOrganizationId) query.sources = query.sources.filter((source) => source !== "CUSTOM");
  if (query.sources.length === 0) return fieldError("sources", "Дор хаяж нэг жагсаалт сонгоно уу");
  // Идэвхжүүлээгүй нэмэлт (улсын) жагсаалтаар тулгуулахгүй
  const locked = lockedSourcesError(query.sources, await allowedSources(session, organization));
  if (locked) return fieldError("sources", locked);

  let usage;
  try {
    usage = await consumeService({
      organizationId: organization?.id,
      service: "SANCTION_SCREENING",
      userId: session.user.id,
      payOverage,
    });
  } catch (err) {
    if (err instanceof UsageError) return usageErrorResponse(err);
    throw err;
  }

  try {
    // Байгууллага өөрийн онооны тохиргоог сонгосон бол түүгээр, эс бөгөөс системийнхээр
    const matching = await resolveMatchingConfig(organization?.id);
    // Байгууллага босгыг түгжсэн бол хүсэлтийн босгыг үл тооцно
    query.threshold = effectiveThreshold(matching, query.threshold);
    const results = await withEntryDetails(
      await findMatches({ ...query, organizationId: customOrganizationId, config: matching.config }),
    );
    const screening = await prisma.screening.create({
      data: {
        ...query,
        // Зөвхөн дугаараар хайсан бол нэр хоосон
        name: query.name ?? "",
        userId: session.user.id,
        organizationId: organization?.id ?? null,
        matchCount: results.length,
        topScore: results[0]?.score ?? 0,
        results,
        matchingSource: matching.source,
        matchingConfig: pickMatchingValues(matching.config),
      },
      select: { id: true },
    });
    await attachUsage(usage, screening.id);
    await logAudit({
      action: "screening.create",
      actor: session.user,
      organizationId: organization?.id ?? null,
      entity: { type: "Screening", id: screening.id },
      summary: `"${query.name ?? `№ ${query.identifier}`}"-г тулгав: ${results.length ? `${results.length} тохирол, дээд оноо ${results[0].score}` : "тохиролгүй"} (${MATCHING_SOURCE_LABELS[matching.source]})`,
      metadata: { sources: query.sources, threshold: query.threshold, charge: usage?.charge ?? null, matchingSource: matching.source },
    });
    return Response.json({ id: screening.id, results });
  } catch (err) {
    // Тулгалт хийгдээгүй тул ашиглалтыг буцаана
    await refundUsage(usage);
    throw err;
  }
}
