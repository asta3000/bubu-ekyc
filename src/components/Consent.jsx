"use client";

import { useState } from "react";
import { useSubmit } from "@/lib/use-submit";
import { Button } from "./Buttons";
import { Checkbox } from "./Inputs";
import { Markdown } from "./Markdown";
import { Message } from "./Messages";

// Нөхцөл, бодлогын хувилбартай зөвшөөрөл (src/lib/terms.js). Сервер 428 { consentRequired } буцаавал
// хэрэглэгчид баримтуудыг харуулж, зөвшөөрвөл зөвшөөрлийн хамт хүсэлтийг дахин илгээнэ.

const CONSENT_REQUIRED_STATUS = 428;

// Гарын үсгийн талбартай хэвлэх (PDF) хуудас
export const documentPdfUrl = ({ key, version }) => `/print/documents/${key}?version=${encodeURIComponent(version)}`;

// Баримт бүрийг нээж уншиж, PDF татах боломжтой жагсаалт
export const ConsentDocuments = ({ documents }) => {
  const [open, setOpen] = useState(documents.length === 1 ? documents[0].key : null);
  return (
    <div className="space-y-2">
      {documents.map((document) => (
        <div key={document.key} className="rounded-lg border border-gray-200">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setOpen(open === document.key ? null : document.key)}
              aria-expanded={open === document.key}
              className="flex items-center gap-2 text-left text-sm font-medium text-gray-900"
            >
              <svg
                viewBox="0 0 20 20"
                className={`h-4 w-4 text-gray-400 transition-transform ${open === document.key ? "rotate-90" : ""}`}
                aria-hidden="true"
              >
                <path fill="currentColor" d="M7.3 5.3a1 1 0 0 1 1.4 0l4 4a1 1 0 0 1 0 1.4l-4 4a1 1 0 0 1-1.4-1.4L10.6 10 7.3 6.7a1 1 0 0 1 0-1.4z" />
              </svg>
              {document.title}
              <span className="font-mono text-xs font-normal text-gray-500">{document.version}</span>
            </button>
            <a href={documentPdfUrl(document)} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline">
              PDF татах ↗
            </a>
          </div>
          {open === document.key && (
            <div className="max-h-[45vh] overflow-y-auto border-t border-gray-200 p-4">
              <Markdown source={document.markdown} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

// Зөвшөөрөл авах хэсэг. onAccept() → зөвшөөрлийн хамт дахин илгээнэ.
const PACKAGE_INTRO =
  "Энэ багцад хамаарах дараах баримтын одоогийн хувилбарыг байгууллага тань зөвшөөрөөгүй байна. Танилцаж, байгууллагынхаа нэрийн өмнөөс зөвшөөрнө үү.";

export const ConsentPanel = ({ documents, pending, error, onAccept, onCancel, cancelLabel = "Буцах", intro = PACKAGE_INTRO }) => {
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">
        {intro} Гарын үсэг зурж баталгаажуулах PDF хувилбарыг &quot;PDF татах&quot;-аар авна.
      </p>
      <Message error={error} />
      <ConsentDocuments documents={documents} />
      <Checkbox
        label="Дээрх баримтуудтай танилцаж, байгууллагынхаа нэрийн өмнөөс зөвшөөрч байна"
        checked={agreed}
        onChange={(event) => setAgreed(event.target.checked)}
      />
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel} disabled={pending}>
          {cancelLabel}
        </Button>
        <Button variant="primary" onClick={onAccept} disabled={!agreed || pending}>
          {pending ? "..." : "Зөвшөөрөөд үргэлжлүүлэх"}
        </Button>
      </div>
    </div>
  );
};

// useSubmit-тэй ижил, гэхдээ сервер зөвшөөрөл шаардвал (428) consentPanel буцааж, хэрэглэгч
// зөвшөөрөхийг хүлээнэ. send()-ийн promise нь зөвшөөрөөд дахин илгээсэн хүсэлтийн хариугаар
// (эсвэл буцаавал { ok: false }) шийдэгдэнэ. Дуудагч consentPanel-ийг form-ийнхоо оронд харуулна.
export function useConsentSubmit(options) {
  const base = useSubmit(options);
  const [consent, setConsent] = useState(null);

  const send = async (url, method, data) => {
    const result = await base.send(url, method, data);
    if (result.status !== CONSENT_REQUIRED_STATUS || !result.consentRequired) return result;
    base.setErrors({});
    return new Promise((resolve) => setConsent({ documents: result.consentRequired, error: null, url, method, data, resolve }));
  };

  const accept = async () => {
    const consents = consent.documents.map(({ key, version }) => ({ key, version }));
    const result = await base.send(consent.url, consent.method, { ...consent.data, consents });
    // Энэ хооронд шинэ хувилбар гарсан бол шинэчилж дахин зөвшөөрүүлнэ
    if (result.status === CONSENT_REQUIRED_STATUS && result.consentRequired) {
      base.setErrors({});
      setConsent({ ...consent, documents: result.consentRequired, error: "Нөхцөл шинэчлэгдсэн байна. Дахин танилцана уу." });
      return;
    }
    setConsent(null);
    consent.resolve(result);
  };

  // Modal хаагдахад (зөвшөөрч дууссаны дараа ч) дуудагдаж болох тул хүлээгдэж буй асуулт байхгүй бол юу ч хийхгүй
  const cancel = () => {
    if (!consent) return;
    setConsent(null);
    consent.resolve({ ok: false, status: 0, errors: {} });
  };

  const consentPanel = consent && (
    <ConsentPanel
      key={consent.documents.map((document) => document.version).join()}
      documents={consent.documents}
      pending={base.pending}
      error={consent.error}
      onAccept={accept}
      onCancel={cancel}
    />
  );

  return { ...base, send, submit: async (...args) => (await send(...args)).ok, consentPanel, cancelConsent: cancel };
}
