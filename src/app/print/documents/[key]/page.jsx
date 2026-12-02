import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DOCUMENTS, readDocument, readDocumentVersion } from "@/lib/content";
import { findConsent, loadClientDetails } from "@/lib/organization-contract";
import { requireOrganizationPage } from "@/lib/organization-access";
import { AccessDenied, Loading } from "@/components/Messages";
import { ConsentNote, LegalMarkdown, LegalSheet, LegalToolbar, SignatureBlock } from "../../_components/legal-document";

// Үйлчилгээний нөхцөл, нууцлалын бодлогыг гарын үсгийн хэсэгтэй нь хэвлэнэ (PDF болгон хадгална).
// ?version= өгвөл тухайн хувилбарыг (зөвшөөрсөн хувилбарын хуулбар), эс бөгөөс одоогийнхыг.
// Байгууллагын зөвшөөрсөн бол хэн, хэзээ зөвшөөрснийг тэмдэглэнэ.
const DocumentPrintContent = async ({ params, searchParams }) => {
  const { organization: access, accessError } = await requireOrganizationPage();
  const { key } = await params;
  const { version: requested } = await searchParams;
  const document = DOCUMENTS[key];
  if (!document?.versioned) notFound();
  const page = { title: document.title };
  if (accessError) return <AccessDenied {...page} error={accessError} />;
  if (!access) return <AccessDenied {...page} error="Байгууллагад харьяалагдах хэрэглэгч л татна." />;

  const content = requested ? await readDocumentVersion(key, String(requested)) : await readDocument(key);
  if (!content?.version) notFound();
  const [{ details: client }, consent] = await Promise.all([
    loadClientDetails(access.id),
    findConsent(access.id, key, content.version),
  ]);

  return (
    <>
      <LegalToolbar />
      <LegalSheet>
        <LegalMarkdown source={content.markdown} />
        <ConsentNote title={document.title} version={content.version} consent={consent} />
        <SignatureBlock client={client} />
      </LegalSheet>
    </>
  );
};

// Session, DB-г request үед уншдаг тул cacheComponents-д Suspense-д ороосон
const DocumentPrintPage = ({ params, searchParams }) => (
  <Suspense fallback={<Loading className="p-4" />}>
    <DocumentPrintContent params={params} searchParams={searchParams} />
  </Suspense>
);

export default DocumentPrintPage;
