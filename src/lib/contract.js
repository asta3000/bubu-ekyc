import { z } from "zod";

// Гэрээ, нөхцөл, бодлогын PDF-ийн гарын үсгийн хэсэг. Client, сервер хоёуланд ашиглана.

// Үйлчилгээ үзүүлэгчийн мэдээлэл (гэрээний гарын үсгийн хүснэгт)
export const PROVIDER = {
  name: "Буби консалтинг ХХК",
  registerNumber: "6682553",
  address: "Баянзүрх дүүрэг, 14-р хороо, Энхтайвны өргөн чөлөө 50-20",
  phone: "+976-60033535",
  email: "info@bubiconsulting.org",
  representative: "Т.Булган",
  position: "Гүйцэтгэх захирал",
};

// Байгууллагын админы гэрээнд бөглөх талбарууд (Organization.contractDetails)
export const CONTRACT_FIELDS = [
  { key: "name", label: "Байгууллагын нэр", max: 200 },
  { key: "registerNumber", label: "Регистрийн дугаар", max: 20 },
  { key: "address", label: "Хаяг", max: 300 },
  { key: "phone", label: "Утас", max: 50 },
  { key: "email", label: "И-мэйл", max: 120 },
  { key: "representative", label: "Эрх бүхий төлөөлөгчийн нэр", max: 120 },
  { key: "position", label: "Албан тушаал", max: 120 },
];

const text = (label, max) =>
  z
    .string({ error: `${label} оруулна уу` })
    .trim()
    .min(1, { error: `${label} оруулна уу` })
    .max(max, { error: `${label} хэт урт байна` });

export const contractDetailsSchema = z.object(
  Object.fromEntries(
    CONTRACT_FIELDS.map(({ key, label, max }) =>
      key === "email" ? [key, text(label, max).pipe(z.email({ error: "И-мэйл хаяг буруу байна" }))] : [key, text(label, max)],
    ),
  ),
);

// Гарын үсгийн хүснэгтийн үйлчлүүлэгчийн мэдээлэл: хадгалсан гэрээний мэдээлэл, эс бөгөөс
// байгууллагын бүртгэлийн мэдээлэл (төлөөлөгч, албан тушаал хоосон)
export const clientDetails = (organization) => {
  const saved = organization?.contractDetails ?? {};
  return {
    name: saved.name ?? organization?.name ?? "",
    registerNumber: saved.registerNumber ?? organization?.registerNumber ?? "",
    address: saved.address ?? organization?.address ?? "",
    phone: saved.phone ?? organization?.phone ?? "",
    email: saved.email ?? organization?.email ?? "",
    representative: saved.representative ?? "",
    position: saved.position ?? "",
  };
};

const BLANK = "....................";

// "2026 оны 12 сарын 02 өдөр" (Улаанбаатарын цагаар)
export const contractDate = (date = new Date()) => {
  const [year, month, day] = new Date(new Date(date).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10).split("-");
  return `${year} оны ${month} сарын ${day} өдөр`;
};

// Гэрээний загварын {{...}} талбаруудыг орлуулна (src/content/contract.md)
export const fillContract = (markdown, { client, date = new Date(), number = "" }) => {
  const values = {
    date: contractDate(date),
    number: number || BLANK,
    clientName: client.name || BLANK,
    clientRegister: client.registerNumber || BLANK,
  };
  return markdown.replace(/\{\{(\w+)\}\}/g, (match, key) => values[key] ?? match);
};
