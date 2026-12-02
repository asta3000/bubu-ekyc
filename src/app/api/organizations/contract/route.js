import { prisma } from "@/lib/prisma";
import { parseBody } from "@/lib/api";
import { contractDetailsSchema } from "@/lib/contract";
import { loadClientDetails } from "@/lib/organization-contract";
import { requireOrgAdminApi } from "@/lib/organization-access";
import { logAudit } from "@/lib/audit/log";

// Гэрээнд бөглөх мэдээлэл: өмнө хадгалсан, эс бөгөөс байгууллагын бүртгэлээс (ORG_ADMIN)
export async function GET() {
  const { error, organization } = await requireOrgAdminApi();
  if (error) return error;
  return Response.json({ details: (await loadClientDetails(organization.id)).details });
}

// Гэрээнд бөглөсөн мэдээллийг хадгална. Дараа нь /print/contract гэрээ болон нууцлалын бодлогыг
// гарын үсгийн хэсэгтэй нь энэ мэдээллээр харуулж PDF болгон хадгална.
export async function PUT(request) {
  const { error, session, organization } = await requireOrgAdminApi();
  if (error) return error;

  const { data, error: invalid } = await parseBody(request, contractDetailsSchema);
  if (invalid) return invalid;

  await prisma.organization.update({ where: { id: organization.id }, data: { contractDetails: data } });
  await logAudit({
    action: "organization.contract_download",
    actor: session.user,
    organizationId: organization.id,
    entity: { type: "Organization", id: organization.id },
    summary: `Гэрээний мэдээллийг бөглөж гэрээ татав (төлөөлөгч: ${data.representative}, ${data.position})`,
  });
  return Response.json({ url: "/print/contract" });
}
