import { parseBody } from "@/lib/api";
import { VERSIONED_KEYS } from "@/lib/content";
import { requireSessionApi } from "@/lib/session";
import { hasPurchasedPackage, missingConsents, recordConsents } from "@/lib/terms";
import { consentsSchema } from "@/lib/validations";

// Нэвтрэхэд харуулсан (TermsGate) нөхцөл, бодлогын шинэ хувилбарыг байгууллагын нэрийн өмнөөс
// зөвшөөрөх. Зөвхөн одоогийн хувилбарыг, багц худалдан авсан байгууллагын хэрэглэгч зөвшөөрнө.
export async function POST(request) {
  const { error, session } = await requireSessionApi();
  if (error) return error;
  const { organizationId } = session.user;
  if (!organizationId) return Response.json({ error: "Таны бүртгэл байгууллагад холбогдоогүй байна" }, { status: 403 });

  const { data, error: invalid } = await parseBody(request, consentsSchema);
  if (invalid) return invalid;

  // Зөвшөөрөл шаардах баримтын түлхүүр л (бусад нь readDocument-д байхгүй)
  const keys = VERSIONED_KEYS.filter((key) => data.consents.some((consent) => consent.key === key));
  const missing = await missingConsents(organizationId, keys);
  const accepted = missing.filter((document) =>
    data.consents.some((consent) => consent.key === document.key && consent.version === document.version),
  );
  if (accepted.length !== missing.length) {
    return Response.json({ error: "Нөхцөл шинэчлэгдсэн байна. Хуудсыг дахин ачаалж уншина уу." }, { status: 409 });
  }
  if (!(await hasPurchasedPackage(organizationId))) {
    return Response.json({ error: "Багц худалдан авахдаа нөхцлийг зөвшөөрнө" }, { status: 400 });
  }

  await recordConsents({ organizationId, user: session.user, documents: accepted, context: "prompt" });
  return Response.json({ message: "Зөвшөөрлийг бүртгэлээ" });
}
