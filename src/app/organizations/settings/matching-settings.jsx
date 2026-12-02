"use client";

import { useState } from "react";
import { PrimaryButton } from "@/components/Buttons";
import { Card } from "@/components/Cards";
import { Explanation, MatchingFields, ScoreTester } from "@/components/MatchingTools";
import { Message } from "@/components/Messages";
import { formatDateTime } from "@/lib/format";
import { useSubmit } from "@/lib/use-submit";

const MODES = [
  {
    value: false,
    label: "Системийн тохиргоог ашиглах",
    hint: "Системийн админы тохируулсан утгаар тулгана. Систем өөрчлөгдөхөд дагаж өөрчлөгдөнө.",
  },
  {
    value: true,
    label: "Өөрийн тохиргоог ашиглах",
    hint: "Доорх утгуудыг байгууллагадаа тохируулж, бүх ажилтны тулгалтад ашиглана.",
  },
];

// Байгууллагын онооны тохиргоо. Системийнхийг сонгосон үед өөрийн утгууд идэвхгүй (disabled)
// харагдаж, хадгалагдсан хэвээр үлдэнэ. own: өөрийн утгууд, system: системийн утгууд.
const OrganizationMatchingSettings = ({ useOwn: savedUseOwn, own, system, updatedAt }) => {
  const [useOwn, setUseOwn] = useState(savedUseOwn);
  const [config, setConfig] = useState(own);
  const { errors, success, pending, submit } = useSubmit();
  // Тайлбар, туршилтад одоо сонгогдсон тохиргоо
  const active = useOwn ? config : system;
  const changed = useOwn !== savedUseOwn || (useOwn && JSON.stringify(config) !== JSON.stringify(own));

  const save = (event) => {
    event.preventDefault();
    submit("/api/organizations/matching", "PUT", useOwn ? { useOwn, config } : { useOwn });
  };

  return (
    <div className="space-y-6">
      <Card
        title="Хориг тулгалтын онооны тохиргоо"
        description="Хадгалсны дараа байгууллагын шинэ тулгалтад үйлчилнэ. Өмнөх тулгалтын үр дүн өөрчлөгдөхгүй. Тулгалт бүрт аль тохиргоог ашигласан нь түүхэнд тэмдэглэгдэнэ."
      >
        <form onSubmit={save} className="space-y-5">
          <Message error={errors.form} success={success} />
          <div className="grid gap-2 sm:grid-cols-2">
            {MODES.map((mode) => (
              <label
                key={String(mode.value)}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${
                  useOwn === mode.value ? "border-blue-600 bg-blue-50" : "border-gray-200"
                }`}
              >
                <input
                  type="radio"
                  name="useOwn"
                  checked={useOwn === mode.value}
                  onChange={() => setUseOwn(mode.value)}
                  className="mt-1 accent-blue-600"
                />
                <span>
                  <span className="block font-medium text-gray-900">{mode.label}</span>
                  <span className="block text-xs text-gray-500">{mode.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {!useOwn && (
            <p className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-600">
              Системийн тохиргоо ашиглагдаж байна. Доорх өөрийн утгууд идэвхгүй бөгөөд хадгалагдсан хэвээр байна;
              &quot;Өөрийн тохиргоог ашиглах&quot;-ыг сонговол дахин идэвхжинэ.
            </p>
          )}
          <MatchingFields
            config={config}
            onChange={(key, value) => setConfig((current) => ({ ...current, [key]: value }))}
            errors={errors}
            disabled={!useOwn}
          />
          <p className="text-xs text-gray-500">
            Нэрнээс хасах утгагүй үгс (LLC, ХХК г.м.) системийн тохиргооных хэвээр ашиглагдана.
            {updatedAt && ` Сүүлд хадгалсан: ${formatDateTime(updatedAt)}.`}
          </p>
          <div className="w-40">
            <PrimaryButton pending={pending} disabled={pending || !changed}>
              Хадгалах
            </PrimaryButton>
          </div>
        </form>
      </Card>
      <Explanation config={active} />
      <ScoreTester config={active} url="/api/organizations/matching/test" />
    </div>
  );
};

export default OrganizationMatchingSettings;
