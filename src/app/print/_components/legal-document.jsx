import { Markdown } from "@/components/Markdown";
import { PROVIDER } from "@/lib/contract";
import { formatDateTime, personName } from "@/lib/format";
import PrintToolbar from "../screenings/[printId]/print-toolbar";

// Гэрээ, нөхцөл, бодлогыг A4 хуудсаар хэвлэх (браузерын хэвлэх цонхноос "Save as PDF"-ээр PDF болно)

export const PDF_HINT = 'Хэвлэх цонхны "Destination / Хэвлэгч" хэсгээс "Save as PDF"-ийг сонгож PDF файлаар хадгална.';

export const LegalToolbar = () => (
  <>
    <style>{"@page { size: A4; margin: 1.5cm; }"}</style>
    <PrintToolbar label="PDF татах / Хэвлэх" hint={PDF_HINT} />
  </>
);

// Нэг баримт: A4 цаас шиг дэлгэцэнд, хэвлэхэд шинэ хуудаснаас эхэлнэ
export const LegalSheet = ({ children }) => (
  <article className="mx-auto mb-8 w-[210mm] space-y-6 bg-white p-[1.5cm] text-gray-900 shadow break-before-page first-of-type:break-before-auto print:m-0 print:w-auto print:p-0 print:shadow-none">
    {children}
  </article>
);

export const LegalMarkdown = ({ source }) => <Markdown source={source} className="text-justify text-[13px] text-gray-900" />;

const Row = ({ label, value }) => (
  <p>
    <span className="text-gray-600">{label}: </span>
    {value || <span className="tracking-widest text-gray-400">......................................</span>}
  </p>
);

const Party = ({ title, details }) => (
  <div className="space-y-1.5">
    <p className="font-semibold">{title}</p>
    <Row label="Байгууллагын нэр" value={details.name} />
    <Row label="Регистрийн дугаар" value={details.registerNumber} />
    <Row label="Хаяг" value={details.address} />
    <Row label="Утас" value={details.phone} />
    <Row label="И-мэйл" value={details.email} />
    <Row label="Эрх бүхий төлөөлөгчийн нэр" value={details.representative} />
    <Row label="Албан тушаал" value={details.position} />
    <div className="pt-8">
      <p className="border-t border-dotted border-gray-500 pt-1 text-xs text-gray-600">Гарын үсэг, тамга</p>
    </div>
  </div>
);

// Гэрээний адил гарын үсгийн хэсэг: үйлчилгээ үзүүлэгч ба үйлчлүүлэгч (client: src/lib/contract.js clientDetails)
export const SignatureBlock = ({ client }) => (
  <section className="grid break-inside-avoid grid-cols-2 gap-8 border-t border-gray-300 pt-6 text-[13px]">
    <Party title="Үйлчилгээ үзүүлэгч:" details={PROVIDER} />
    <Party title="Үйлчлүүлэгч:" details={client} />
  </section>
);

// Цахим зөвшөөрлийн тэмдэглэл. consent: { createdAt, user } эсвэл null (зөвшөөрөөгүй)
export const ConsentNote = ({ title, version, consent }) => (
  <p className="break-inside-avoid rounded border border-gray-300 px-3 py-2 text-xs text-gray-700">
    {title} · хувилбар <span className="font-mono">{version}</span>
    {consent
      ? ` · Системд цахимаар зөвшөөрсөн: ${personName(consent.user)} (${consent.user.email}), ${formatDateTime(consent.createdAt)}`
      : " · Системд цахимаар зөвшөөрөөгүй байна"}
  </p>
);
