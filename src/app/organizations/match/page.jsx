import { prisma } from "@/lib/prisma";
import { allowedSources } from "@/lib/billing/addons";
import { formatDate } from "@/lib/format";
import { countryOptions } from "@/lib/screening/countries";
import { resolveMatchingConfig } from "@/lib/screening/matching-settings";
import { organizationScope, requireOrganizationPage } from "@/lib/organization-access";
import { CUSTOM_SOURCE, SANCTION_SOURCES } from "@/lib/sanctions/sources";
import { AccessDenied } from "@/components/Messages";
import { PageTitle } from "@/components/Titles";
import MatchForm from "../_components/match-form";
import MatchHistory from "../_components/match-history";
import ServiceAllowance from "../_components/service-allowance";

export const metadata = { title: "Хориг тулгах" };

const PAGE = {
  title: "Хоригийн жагсаалттай тулгах",
  description:
    "Харилцагч НҮБ, ЕХ, АНУ, Их Британи, Дэлхийн банк, идэвхжүүлсэн улсын нэмэлт болон байгууллагынхаа өөрийн хоригийн жагсаалтад орсон эсэхийг шалгана.",
};

const HISTORY_LIMIT = 30;

// Жагсаалт бүрийн бичлэгийн тоо, сүүлд шинэчлэгдсэн (амжилттай импортолсон) огноо.
// Идэвхжүүлээгүй нэмэлт жагсаалт locked болж сонгох боломжгүй харагдана.
async function sourceStats(allowed) {
  const [counts, imports] = await Promise.all([
    prisma.sanctionEntry.groupBy({ by: ["source"], _count: { _all: true } }),
    prisma.sanctionImport.findMany({
      where: { status: "SUCCESS" },
      orderBy: { startedAt: "desc" },
      distinct: ["source"],
      select: { source: true, startedAt: true },
    }),
  ]);
  return SANCTION_SOURCES.map(({ key, name, addon }) => {
    const updatedAt = imports.find((row) => row.source === key)?.startedAt;
    return {
      key,
      name,
      addon: Boolean(addon),
      locked: !allowed.has(key),
      count: counts.find((row) => row.source === key)?._count._all ?? 0,
      updatedAt: updatedAt ? formatDate(updatedAt) : null,
    };
  });
}

// Байгууллагын идэвхтэй өөрийн жагсаалтууд нэг сонголт болно. Бичлэггүй бол идэвхгүй харагдана.
async function customSourceStats(organizationId) {
  const where = { organizationId, status: "ACTIVE" };
  const [count, latest] = await Promise.all([
    prisma.sanctionEntry.count({ where: { list: where } }),
    prisma.sanctionList.findFirst({ where, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
  ]);
  if (!latest) return [];
  return [{ key: CUSTOM_SOURCE.key, name: CUSTOM_SOURCE.name, count, updatedAt: formatDate(latest.updatedAt) }];
}

// searchParams: баталгаажуулалтаас ирэхэд name, birthDate, subjectType-ээр form-ыг бөглөнө
const MatchPage = async ({ searchParams }) => {
  const { session, organization, accessError } = await requireOrganizationPage();
  if (accessError) return <AccessDenied {...PAGE} error={accessError} />;

  const isAdmin = session.user.role === "ADMIN";
  const [sources, customSources, screenings, matching] = await Promise.all([
    allowedSources(session, organization).then(sourceStats),
    isAdmin ? [] : customSourceStats(organization.id),
    prisma.screening.findMany({
      where: organizationScope(organization),
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
      select: {
        id: true,
        name: true,
        identifier: true,
        subjectType: true,
        matchCount: true,
        topScore: true,
        createdAt: true,
        user: { select: { firstName: true, lastName: true } },
        organization: { select: { name: true } },
      },
    }),
    // Байгууллагын сонгосон тохиргооны анхны босго, түгжсэн эсэх
    resolveMatchingConfig(organization?.id),
  ]);

  return (
    <>
      <PageTitle
        {...PAGE}
        aside={<ServiceAllowance organization={organization} service="SANCTION_SCREENING" size="large" />}
      />
      <MatchForm
        countries={countryOptions()}
        sources={[...sources, ...customSources]}
        defaults={await searchParams}
        defaultThreshold={matching.config.defaultThreshold}
        thresholdLocked={matching.lockThreshold}
        matchingSource={matching.source}
      />
      <div className="space-y-3">
        <h2 className="text-base font-semibold">
          {/* Бүх эрх зөвхөн өөрийн байгууллагынхыг харна (organizationScope) */}
          {organization ? `${organization.name} — тулгалтын түүх` : "Тулгалтын түүх"}
        </h2>
        <MatchHistory screenings={screenings} />
      </div>
    </>
  );
};

export default MatchPage;
