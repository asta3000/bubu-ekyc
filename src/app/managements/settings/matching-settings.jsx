"use client";

import { useState } from "react";
import { Button, PrimaryButton } from "@/components/Buttons";
import { Card } from "@/components/Cards";
import { Textarea } from "@/components/Inputs";
import { Explanation, MatchingFields, ScoreTester } from "@/components/MatchingTools";
import { Message } from "@/components/Messages";
import { useSubmit } from "@/lib/use-submit";
import { DEFAULT_MATCHING } from "@/lib/screening/config";

// Онооны тохиргоо: тайлбар, утгууд, турших хэрэгсэл. initial: хадгалсан (эсвэл анхны) утгууд
const MatchingSettings = ({ initial }) => {
  const [config, setConfig] = useState(initial);
  const [stopWords, setStopWords] = useState(initial.stopWords.join(", "));
  const { errors, success, pending, send, submit } = useSubmit();

  const payload = { ...config, stopWords };

  const save = (event) => {
    event.preventDefault();
    submit("/api/managements/settings/matching", "PUT", payload);
  };

  const reset = async () => {
    if (!window.confirm("Онооны тохиргоог анхны утгад буцаах уу?")) return;
    if (!(await send("/api/managements/settings/matching", "DELETE")).ok) return;
    setConfig(DEFAULT_MATCHING);
    setStopWords(DEFAULT_MATCHING.stopWords.join(", "));
  };

  return (
    <div className="space-y-6">
      <Explanation config={config} />
      <Card title="Онооны тохиргоо" description="Хадгалсны дараа шинэ тулгалтад үйлчилнэ. Өмнөх тулгалтын үр дүн өөрчлөгдөхгүй. Өөрийн тохиргоог сонгосон байгууллагад утгагүй үгсээс бусад нь үйлчлэхгүй.">
        <form onSubmit={save} className="space-y-5">
          <Message error={errors.form} success={success} />
          <MatchingFields config={config} onChange={(key, value) => setConfig((current) => ({ ...current, [key]: value }))} errors={errors} />
          <Textarea
            label="Нэрнээс хасах утгагүй үгс (таслалаар)"
            rows={3}
            value={stopWords}
            onChange={(event) => setStopWords(event.target.value)}
            error={errors.stopWords}
          />
          <div className="flex flex-wrap gap-2">
            <div className="w-40">
              <PrimaryButton pending={pending}>Хадгалах</PrimaryButton>
            </div>
            <Button onClick={reset} disabled={pending}>
              Анхны утгад буцаах
            </Button>
          </div>
        </form>
      </Card>
      <ScoreTester config={payload} url="/api/managements/settings/matching/test" />
    </div>
  );
};

export default MatchingSettings;
