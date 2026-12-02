import { parseBody } from "@/lib/api";
import { requireOrgAdminApi } from "@/lib/organization-access";
import { getOrganizationMatching } from "@/lib/screening/matching-settings";
import { explainMatch } from "@/lib/screening/text";
import { organizationMatchingTestSchema } from "@/lib/validations";

// Хоёр нэрийн оноог задаргаатай нь тооцно (ORG_ADMIN). config өгвөл (хадгалаагүй form-ын утга)
// түүгээр, үгүй бол байгууллагын хадгалсан утгаар. Утгагүй үгс системийнх.
export async function POST(request) {
  const { error, organization } = await requireOrgAdminApi();
  if (error) return error;

  const { data, error: invalid } = await parseBody(request, organizationMatchingTestSchema);
  if (invalid) return invalid;

  const { system, own } = await getOrganizationMatching(organization.id);
  return Response.json(explainMatch(data.query, data.candidate, { ...system, ...(data.config ?? own) }));
}
