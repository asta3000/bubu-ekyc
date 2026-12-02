import { prisma } from "@/lib/prisma";
import { clientDetails } from "@/lib/contract";

// Гэрээ, нөхцлийн PDF-ийн гарын үсгийн хэсэгт хэрэгтэй байгууллагын мэдээлэл (сервер)

// Буцаах: { details, saved } (details: clientDetails, saved: гэрээний мэдээлэл бөглөсөн эсэх)
export async function loadClientDetails(organizationId) {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { name: true, registerNumber: true, address: true, phone: true, email: true, contractDetails: true },
  });
  return { details: clientDetails(organization), saved: Boolean(organization?.contractDetails) };
}

// Байгууллагын тухайн баримтын хувилбарт өгсөн зөвшөөрөл (хэн, хэзээ) эсвэл null
export const findConsent = (organizationId, key, version) =>
  version
    ? prisma.documentConsent.findUnique({
        where: { organizationId_key_version: { organizationId, key, version } },
        select: { createdAt: true, user: { select: { firstName: true, lastName: true, email: true } } },
      })
    : null;
