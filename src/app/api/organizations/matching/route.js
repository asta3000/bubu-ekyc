import { parseBody } from "@/lib/api";
import { requireOrgAdminApi } from "@/lib/organization-access";
import { getOrganizationMatching, saveOrganizationMatching } from "@/lib/screening/matching-settings";
import { organizationMatchingSchema } from "@/lib/validations";
import { diffChanges, logAudit } from "@/lib/audit/log";

// Байгууллагын тулгалтын онооны тохиргоо (ORG_ADMIN): өөрийнхийг эсвэл системийнхийг ашиглах.
// Системийнх рүү буцахад өөрийн утгууд хадгалагдсан (идэвхгүй) хэвээр үлдэнэ.
export async function PUT(request) {
  const { error, session, organization } = await requireOrgAdminApi();
  if (error) return error;

  const { data, error: invalid } = await parseBody(request, organizationMatchingSchema);
  if (invalid) return invalid;

  const before = await getOrganizationMatching(organization.id);
  // Системийнх рүү буцахад (config-гүй) өөрийн хадгалсан утгууд хэвээр; анх хадгалж байгаа бол
  // өөрийн утгыг системийнхээс хуулна (before.own)
  await saveOrganizationMatching(
    organization.id,
    { useOwn: data.useOwn, config: data.config, initialConfig: before.own },
    session.user.id,
  );
  await logAudit({
    action: "organization.matching",
    actor: session.user,
    organizationId: organization.id,
    entity: { type: "Organization", id: organization.id },
    summary: data.useOwn
      ? "Хориг тулгалтад байгууллагын өөрийн онооны тохиргоог ашиглахаар хадгалав"
      : "Хориг тулгалтад системийн онооны тохиргоог ашиглахаар сонгов (өөрийн тохиргоо идэвхгүй)",
    changes: diffChanges({ useOwn: before.useOwn, ...before.own }, { useOwn: data.useOwn, ...(data.config ?? before.own) }),
  });
  return Response.json({
    message: data.useOwn
      ? "Өөрийн тохиргоо хадгалагдлаа. Дараагийн тулгалтаас үйлчилнэ."
      : "Системийн тохиргоог ашиглана. Өөрийн тохиргоо идэвхгүй хадгалагдлаа.",
  });
}
