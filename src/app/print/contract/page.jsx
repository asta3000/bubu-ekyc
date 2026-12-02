import { Suspense } from "react";
import { DOCUMENTS, readDocument } from "@/lib/content";
import { fillContract } from "@/lib/contract";
import { findConsent, loadClientDetails } from "@/lib/organization-contract";
import { requireOrgAdminPage } from "@/lib/organization-access";
import { AccessDenied, Loading } from "@/components/Messages";
import { ConsentNote, LegalMarkdown, LegalSheet, LegalToolbar, SignatureBlock } from "../_components/legal-document";

// Байгууллагын админы бөглөсөн мэдээллээр (Organization.contractDetails) гэрээ ба түүнийг дагах
// нууцлалын бодлогыг гарын үсгийн хэсэгтэй нь хэвлэнэ (PDF болгон хадгална). Мэдээллийг хэрэглэгчийн
// цэсний "Гэрээ татах"-аас бөглөнө (/api/organizations/contract).
const ContractPrintContent = async () => {
  const { organization: access, accessError } = await requireOrgAdminPage();
  const page = { title: "Гэрээ" };
  if (accessError) return <AccessDenied {...page} error={accessError} />;

  const { details: client, saved } = await loadClientDetails(access.id);
  if (!saved) {
    return <AccessDenied {...page} error='Гэрээний мэдээлэл бөглөөгүй байна. Хэрэглэгчийн цэснээс "Гэрээ татах"-ыг дарж бөглөнө үү.' />;
  }
  const [contract, privacy] = await Promise.all([readDocument("contract"), readDocument("privacy")]);
  const consent = await findConsent(access.id, "privacy", privacy.version);

  return (
    <>
      <LegalToolbar />
      <LegalSheet>
        <LegalMarkdown source={fillContract(contract.markdown, { client })} />
        <SignatureBlock client={client} />
      </LegalSheet>
      <LegalSheet>
        <LegalMarkdown source={privacy.markdown} />
        <ConsentNote title={DOCUMENTS.privacy.title} version={privacy.version} consent={consent} />
        <SignatureBlock client={client} />
      </LegalSheet>
    </>
  );
};

// Session, DB-г request үед уншдаг тул cacheComponents-д Suspense-д ороосон
const ContractPrintPage = () => (
  <Suspense fallback={<Loading className="p-4" />}>
    <ContractPrintContent />
  </Suspense>
);

export default ContractPrintPage;
