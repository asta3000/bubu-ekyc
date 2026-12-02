"use client";

import { useEffect, useState } from "react";
import { CONTRACT_FIELDS } from "@/lib/contract";
import { sendJson } from "@/lib/fetcher";
import { PrimaryButton } from "./Buttons";
import { Input } from "./Inputs";
import { Message } from "./Messages";
import { Modal } from "./Modals";

// Байгууллагын админ гэрээнд бөглөх мэдээллийг оруулж, гэрээ + нууцлалын бодлогын PDF-ийг авна
export const ContractModal = ({ open, onClose }) => {
  const [details, setDetails] = useState(null);
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    sendJson("/api/organizations/contract").then((result) =>
      result.ok ? setDetails(result.details) : setErrors(result.errors),
    );
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    // Popup хориглохоос сэргийлж цонхыг дарсан даруйд нээнэ
    const win = window.open("", "_blank");
    setPending(true);
    const result = await sendJson("/api/organizations/contract", "PUT", details);
    setPending(false);
    if (!result.ok) {
      win?.close();
      setErrors(result.errors);
      return;
    }
    setErrors({});
    if (win) win.location.href = result.url;
    else window.location.href = result.url;
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Гэрээ татах"
      description="Гэрээнд бөглөх мэдээллийг шалгаж оруулна уу. Гэрээ болон Нууцлал ба мэдээллийн аюулгүй байдлын бодлого гарын үсгийн хэсэгтэйгээ PDF-ээр гарна."
    >
      <form onSubmit={submit} className="space-y-3">
        <Message error={errors.form} />
        {details ? (
          CONTRACT_FIELDS.map((field) => (
            <Input
              key={field.key}
              label={field.label}
              value={details[field.key] ?? ""}
              maxLength={field.max}
              error={errors[field.key]}
              onChange={(event) => setDetails({ ...details, [field.key]: event.target.value })}
            />
          ))
        ) : (
          <p className="text-sm text-gray-500">Ачаалж байна...</p>
        )}
        <PrimaryButton pending={pending} disabled={!details || pending}>
          Гэрээ татах (PDF)
        </PrimaryButton>
      </form>
    </Modal>
  );
};
