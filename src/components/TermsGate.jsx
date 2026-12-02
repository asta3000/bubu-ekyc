"use client";

import { useEffect, useState } from "react";
import { useSubmit } from "@/lib/use-submit";
import { Button } from "./Buttons";
import { ConsentDocuments, ConsentPanel } from "./Consent";
import { Modal } from "./Modals";

// Нэвтрэх бүрт нэг удаа харуулна: хаасныг sessionStorage-д тэмдэглэж, гарахад (Bars-ийн logout) арилгана.
export const TERMS_SEEN_PREFIX = "verdecx-terms-seen:";

const storage = {
  get: (key) => {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key) => {
    try {
      window.sessionStorage.setItem(key, "1");
    } catch {}
  },
};

export const clearTermsSeen = () => {
  try {
    Object.keys(window.sessionStorage)
      .filter((key) => key.startsWith(TERMS_SEEN_PREFIX))
      .forEach((key) => window.sessionStorage.removeItem(key));
  } catch {}
};

// prompt: { mode: "view" | "accept", documents: [{ key, title, version, markdown }] } (src/lib/terms.js).
// accept: багц худалдан авсан байгууллагад шинэ хувилбарыг байгууллагын нэрийн өмнөөс зөвшөөрүүлнэ.
// view: зөвхөн үнэгүй туршилтын багцтай байгууллагад уншуулна (багц худалдан авахдаа зөвшөөрнө).
export const TermsGate = ({ userId, prompt }) => {
  const versions = prompt.documents.map((document) => `${document.key}@${document.version}`).join(",");
  const key = `${TERMS_SEEN_PREFIX}${userId}:${versions}:${prompt.mode}`;
  const [open, setOpen] = useState(false);
  const { errors, pending, submit } = useSubmit();

  useEffect(() => {
    if (!storage.get(key)) setOpen(true);
  }, [key]);

  const close = () => {
    storage.set(key);
    setOpen(false);
  };

  const accept = async () => {
    const consents = prompt.documents.map(({ key: documentKey, version }) => ({ key: documentKey, version }));
    if (await submit("/api/profile/terms", "POST", { consents })) setOpen(false);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={prompt.mode === "accept" ? "Нөхцөл шинэчлэгдлээ" : "Үйлчилгээний нөхцөл"}
      description={
        prompt.mode === "accept"
          ? "Үйлчилгээг үргэлжлүүлэн ашиглахын өмнө шинэ хувилбартай танилцаж зөвшөөрнө үү."
          : "Системийг ашиглахын өмнө үйлчилгээний нөхцөлтэй танилцана уу. Багц худалдан авахдаа зөвшөөрнө."
      }
      className="max-w-3xl"
    >
      {prompt.mode === "accept" ? (
        <ConsentPanel
          documents={prompt.documents}
          pending={pending}
          error={errors.form ?? errors.consents}
          onAccept={accept}
          onCancel={close}
          cancelLabel="Дараа унших"
          intro="Дараах баримтын шинэ хувилбар нийтлэгдсэн тул байгууллагынхаа нэрийн өмнөөс дахин зөвшөөрнө үү."
        />
      ) : (
        <>
          <ConsentDocuments documents={prompt.documents} />
          <div className="flex justify-end">
            <Button variant="primary" onClick={close}>
              Танилцлаа
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
};
