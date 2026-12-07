"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PrimaryButton } from "@/components/Buttons";
import { Card } from "@/components/Cards";
import { Checkbox, FieldError, Input, Select } from "@/components/Inputs";
import { Message } from "@/components/Messages";
import { withOverageConfirm } from "@/lib/billing/client";
import { sendForm, sendJson } from "@/lib/fetcher";
import { BatchResults } from "./batch-results";
import { SUBJECT_LABELS } from "./labels";
import MatchResults from "./match-results";

const SUBJECT_OPTIONS = Object.entries(SUBJECT_LABELS).map(([value, label]) => ({ value, label }));

const MODES = [
  { value: "single", label: "Нэг харилцагч" },
  { value: "batch", label: "Файлаар олноор (xlsx)" },
];
const THRESHOLD_VALUES = [70, 75, 80, 85, 90, 95];

// Админы тохируулсан анхны босго жагсаалтад байхгүй бол нэмнэ
const thresholdOptions = (defaultThreshold) =>
  [...new Set([...THRESHOLD_VALUES, defaultThreshold])].sort((a, b) => a - b).map((value) => ({ value, label: `${value}%` }));

// Жагсаалтын нэрний доорх тайлбар: бичлэгийн тоо, сүүлд шинэчлэгдсэн огноо
const sourceDescription = ({ key, count, updatedAt, locked }) =>
  locked
    ? "Нэмэлт жагсаалт: Багц, төлбөр хэсгээс идэвхжүүлнэ"
    : key === "CUSTOM" && !count
      ? "Бичлэггүй: Өөрийн жагсаалт хэсгээс нэмнэ"
      : updatedAt
        ? `${count.toLocaleString("en-US")} бичлэг · ${updatedAt}-нд шинэчлэгдсэн`
        : "Импортлогдоогүй";

// Тулгалтын явц. Сервер явцаа мэдээлдэггүй тул хүсэлт хүлээх хооронд 95% хүртэл
// аажмаар өсгөж, хариу ирэхэд 100% болгоод нууна. Идэвхгүй үед null.
const useProgress = (active) => {
  const [value, setValue] = useState(null);
  useEffect(() => {
    if (active) {
      setValue(0);
      const timer = setInterval(() => setValue((current) => current + (95 - current) * 0.05), 150);
      return () => clearInterval(timer);
    }
    setValue((current) => (current === null ? null : 100));
    const timer = setTimeout(() => setValue(null), 500);
    return () => clearTimeout(timer);
  }, [active]);
  return value;
};

const MatchProgress = ({ value }) => (
  <div className="space-y-1.5">
    <div className="flex justify-between text-xs text-gray-600">
      <span>{value < 100 ? "Жагсаалтуудтай тулгаж байна..." : "Дууслаа"}</span>
      <span className="font-medium tabular-nums">{Math.round(value)}%</span>
    </div>
    <div
      role="progressbar"
      aria-label="Тулгалтын явц"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className="h-2 overflow-hidden rounded-full bg-gray-100"
    >
      <div className="h-full rounded-full bg-blue-600 transition-[width] duration-150 ease-out" style={{ width: `${value}%` }} />
    </div>
  </div>
);

// Харилцагчийн мэдээллээр хоригийн жагсаалттай тулгана.
// countries: [{ value, label }], sources: [{ key, name, count, updatedAt, locked }],
// defaults: URL-аас ирсэн анхны утга { name, birthDate, subjectType }
// defaultThreshold: онооны тохиргооны анхны босго. thresholdLocked: түгжээтэй бол ажилтан өөрчлөхгүй
// (системийн тохиргоотой үед үргэлж; сервер ч мөн түгжсэн босгыг ашиглана).
// matchingSource: SYSTEM | ORGANIZATION — түгжсэн тохиргооны эх үүсвэрийг харуулна
const MatchFormBody = ({
  countries,
  sources,
  defaults = {},
  defaultThreshold = 85,
  thresholdLocked = false,
  matchingSource = "SYSTEM",
}) => {
  const router = useRouter();
  const [mode, setMode] = useState("single");
  const [subjectType, setSubjectType] = useState(defaults.subjectType ?? "INDIVIDUAL");
  const [state, setState] = useState({ errors: {} });
  const [pending, setPending] = useState(false);
  const progress = useProgress(pending);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    setPending(true);
    let result;
    if (mode === "batch") {
      result = await withOverageConfirm((payOverage) => {
        form.set("payOverage", payOverage ? "1" : "");
        return sendForm("/api/organizations/match/batch", "POST", form);
      });
      setState(result.ok ? { errors: {}, batch: { results: result.results, errors: result.errors } } : { errors: result.errors });
    } else {
      const data = { ...Object.fromEntries(form), sources: form.getAll("sources") };
      // Нэр, дугаарын аль нь ч хоосон бол хүсэлт илгээхгүй (багцын тоо хасагдахгүй)
      if (!String(data.name ?? "").trim() && !String(data.identifier ?? "").trim()) {
        setPending(false);
        setState({ errors: { name: "Нэр эсвэл бичиг баримтын дугаарын аль нэгийг оруулна уу" } });
        return;
      }
      result = await withOverageConfirm((payOverage) =>
        sendJson("/api/organizations/match", "POST", { ...data, payOverage }),
      );
      setState(result.ok ? { errors: {}, results: result.results, screeningId: result.id } : { errors: result.errors });
    }
    setPending(false);
    // Доорх түүхэнд шинэ шалгалт нэмэгдэнэ
    if (result.ok) router.refresh();
  };

  const isIndividual = subjectType === "INDIVIDUAL";
  // key: тохиргоо (босго, түгжээ) өөрчлөгдвөл анхны утгаа шинээр авна
  const thresholdSelect = thresholdLocked ? (
    <div key={`locked:${defaultThreshold}`} className="space-y-1">
      {/* Идэвхгүй select form-д орохгүй тул утгыг нууц талбараар илгээнэ */}
      <input type="hidden" name="threshold" value={defaultThreshold} />
      <Select
        label="Тохирлын босго"
        value={String(defaultThreshold)}
        options={thresholdOptions(defaultThreshold)}
        error={state.errors.threshold}
        disabled
      />
      <p className="text-xs text-gray-500">
        {matchingSource === "ORGANIZATION" ? "Байгууллагын тохиргоогоор" : "Системийн тохиргоогоор"} түгжигдсэн
      </p>
    </div>
  ) : (
    <Select
      key={`open:${defaultThreshold}`}
      label="Тохирлын босго"
      name="threshold"
      defaultValue={String(defaultThreshold)}
      options={thresholdOptions(defaultThreshold)}
      error={state.errors.threshold}
    />
  );

  return (
    <div className="space-y-6">
      <Card
        title="Харилцагчийг тулгах"
        description={
          mode === "batch"
            ? "Загварыг татаж аваад харилцагчдын мэдээллийг мөр бүрт оруулна. Мөр бүр тусдаа тулгалт болж түүхэнд хадгалагдана."
            : "Нэр эсвэл бичиг баримтын дугаарын аль нэгийг оруулна. Нэрээр хайхад төрсөн огноо, улс, дугаар нэмбэл тохирлыг нарийвчилж, хуурамч тохирлыг багасгана. Зөвхөн дугаараар хайвал дугаар нь таарсан бичлэгийг л олно."
        }
      >
        <div className="mb-4 inline-grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1" role="tablist">
          {MODES.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={mode === item.value}
              onClick={() => {
                setMode(item.value);
                setState({ errors: {} });
              }}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
                mode === item.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <form key={mode} onSubmit={handleSubmit} className="space-y-4">
          <Message error={state.errors.form} />
          {mode === "batch" ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-1 md:col-span-1 xl:col-span-3">
                <Input
                  label="Excel файл (.xlsx)"
                  name="file"
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  error={state.errors.file}
                  required
                />
                <p className="text-xs text-gray-500">
                  200 хүртэл мөр, 2MB хүртэл.{" "}
                  <a href="/api/organizations/match/template" download className="font-medium text-blue-600 hover:underline">
                    Загвар татах (.xlsx)
                  </a>
                </p>
              </div>
              {thresholdSelect}
            </div>
          ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Select
              label="Төрөл"
              name="subjectType"
              value={subjectType}
              onChange={(event) => setSubjectType(event.target.value)}
              placeholder="Бүгд"
              options={SUBJECT_OPTIONS}
              error={state.errors.subjectType}
            />
            <div className="md:col-span-1 xl:col-span-3">
              <Input
                label={isIndividual ? "Овог, нэр" : "Нэр"}
                name="name"
                defaultValue={defaults.name}
                placeholder={isIndividual ? "Жишээ: Bat-Erdene Dorj, Батын Дорж" : "Жишээ: Golden Gobi LLC"}
                maxLength={200}
                error={state.errors.name}
                autoFocus
              />
            </div>
            {/* Жагсаалтууд зөвхөн хувь хүний төрсөн огноог агуулдаг */}
            <Input
              label="Төрсөн он / огноо"
              name="birthDate"
              defaultValue={defaults.birthDate}
              placeholder="1975 эсвэл 1975-03-21"
              maxLength={10}
              error={state.errors.birthDate}
              disabled={Boolean(subjectType) && !isIndividual}
            />
            <Select
              label={isIndividual ? "Иргэншил / оршин суугаа улс" : "Бүртгэлтэй улс"}
              name="country"
              defaultValue=""
              placeholder="Сонгоогүй"
              options={countries}
              error={state.errors.country}
            />
            <Input
              label={subjectType === "VESSEL" ? "IMO дугаар" : "Бичиг баримтын дугаар"}
              name="identifier"
              placeholder={isIndividual ? "Паспорт, регистр" : "Регистр, IMO, татварын дугаар"}
              maxLength={100}
              error={state.errors.identifier}
            />
            {thresholdSelect}
          </div>
          )}

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-700">Жагсаалтууд</legend>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {sources.map((source) => (
                <Checkbox
                  key={source.key}
                  name="sources"
                  value={source.key}
                  label={source.name}
                  description={sourceDescription(source)}
                  defaultChecked={source.count > 0 && !source.locked}
                  disabled={source.count === 0 || source.locked}
                />
              ))}
            </div>
            <FieldError error={state.errors.sources} />
          </fieldset>

          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">{progress !== null && <MatchProgress value={progress} />}</div>
            <div className="w-40 shrink-0">
              <PrimaryButton pending={pending} pendingText="Тулгаж байна...">
                Тулгах
              </PrimaryButton>
            </div>
          </div>
        </form>
      </Card>

      {state.results && <MatchResults results={state.results} screeningId={state.screeningId} />}
      {state.batch && <BatchResults {...state.batch} />}
    </div>
  );
};

// cacheComponents-ийн үед Next.js хуудсыг Activity-ээр нууж state-ийг нь хадгалдаг тул өмнөх
// оролт, үр дүн, хуучин босго буцаж ороход үлдэж байсан. Шинээр орох (push/replace) бүрт form-ыг
// reset хийнэ; browser back/forward-д хадгална. URL-аас ирсэн анхны утга өөрчлөгдөхөд мөн.
const MatchForm = (props) => {
  const { bfcacheId } = useRouter();
  return <MatchFormBody key={`${bfcacheId}:${JSON.stringify(props.defaults ?? {})}`} {...props} />;
};

export default MatchForm;
