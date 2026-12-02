"use client";

import { useState } from "react";
import { Checkbox, FieldError, Input, Textarea } from "@/components/Inputs";
import { EmptyState, Message } from "@/components/Messages";
import { Modal } from "@/components/Modals";
import { Cell, Table } from "@/components/Tables";
import { BILLABLE_SERVICES, includesQuota, requiresContract, serviceName } from "@/lib/billing/services";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/Buttons";
import { FormActions, RowActions, StatusBadge, StatusSelect, Toolbar, useSubmit } from "../_components/ui";

const API = "/api/managements/packages";

// Үйлчилгээ бүрийн мөр: багтах эсэх, багцад багтах тоо, задгай үнэ
const ServiceRow = ({ service, item }) => {
  const [enabled, setEnabled] = useState(Boolean(item));
  return (
    <div className="grid items-end gap-3 rounded-lg border border-gray-200 p-3 sm:grid-cols-[1fr_8rem_8rem]">
      <Checkbox
        label={service.name}
        checked={enabled}
        onChange={(event) => setEnabled(event.target.checked)}
        className="pb-2"
      />
      <Input
        label="Тоо"
        name={`quota.${service.key}`}
        type="number"
        min={0}
        defaultValue={item?.quota ?? 0}
        disabled={!enabled}
      />
      <Input
        label="Задгай үнэ (₮)"
        name={`unitPrice.${service.key}`}
        type="number"
        min={0}
        defaultValue={item?.unitPrice ?? 0}
        disabled={!enabled}
      />
      {enabled && <input type="hidden" name="services" value={service.key} />}
    </div>
  );
};

// pkg өгвөл засна, үгүй бол шинээр үүсгэнэ
// onSaved(result): хадгалсны дараах серверийн хариу (үнийн өөрчлөлт мэдээлэх эсэхийг асуухад)
const PackageForm = ({ pkg, onDone, onSaved }) => {
  const { errors, pending, send } = useSubmit();
  const [basePrice, setBasePrice] = useState(String(pkg?.basePrice ?? ""));

  const handleSubmit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = {
      name: form.get("name"),
      description: form.get("description"),
      basePrice: form.get("basePrice"),
      durationDays: form.get("durationDays"),
      contractRequired: form.get("contractRequired") === "on",
      status: form.get("status"),
      items: form.getAll("services").map((service) => ({
        service,
        quota: form.get(`quota.${service}`),
        unitPrice: form.get(`unitPrice.${service}`),
      })),
    };
    const result = pkg ? await send(`${API}/${pkg.id}`, "PATCH", data) : await send(API, "POST", data);
    if (!result.ok) return;
    onDone();
    onSaved?.(result);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Message error={errors.form} />
      <Input label="Нэр" name="name" defaultValue={pkg?.name} maxLength={100} error={errors.name} autoFocus required />
      <Textarea label="Тайлбар" name="description" defaultValue={pkg?.description ?? ""} rows={2} maxLength={500} error={errors.description} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Суурь үнэ (₮)"
          name="basePrice"
          type="number"
          min={0}
          value={basePrice}
          onChange={(event) => setBasePrice(event.target.value)}
          error={errors.basePrice}
          required
        />
        <Input
          label="Хугацаа (хоног)"
          name="durationDays"
          type="number"
          min={1}
          placeholder="Хугацаагүй"
          defaultValue={pkg?.durationDays ?? ""}
          error={errors.durationDays}
        />
        <StatusSelect defaultValue={pkg?.status} error={errors.status} />
      </div>
      <Checkbox
        label="Гэрээ шаардана"
        description="Зөвхөн гэрээ байгуулсан байгууллага идэвхжүүлнэ. Сонгоогүй бол гэрээгүй байгууллагад зориулсан багц: шинээр бүртгүүлсэн байгууллагад суурь үнэ нь хамгийн бага ийм багц автоматаар идэвхжинэ."
        name="contractRequired"
        defaultChecked={pkg ? requiresContract(pkg) : true}
        error={errors.contractRequired}
      />
      <div className="space-y-2">
        <p className="text-sm font-medium text-gray-700">Үйлчилгээнүүд</p>
        <p className="text-xs text-gray-500">
          {Number(basePrice) > 0
            ? "Суурь үнэ төлсний дараа тоогоо байгууллагын ажилтнууд дундаа хэрэглэнэ. Тоо дууссаны дараа ашиглах бүрт задгай үнийг хэтэвчнээс төлнө."
            : "Суурь үнэ 0 үед тоо оруулбал тэр хэмжээгээр үнэгүй ашиглаж, дууссаны дараа задгай үнээр төлнө. Тоо 0 бол бүх ашиглалт задгай үнээр хэтэвчнээс төлөгдөнө."}
          {" "}Задгай үнэ 0 бол тоо дууссаны дараа ашиглах боломжгүй.
        </p>
        {BILLABLE_SERVICES.map((service) => (
          <ServiceRow
            key={service.key}
            service={service}
            item={pkg?.items.find((item) => item.service === service.key)}
          />
        ))}
        <FieldError error={errors.items} />
      </div>
      <FormActions pending={pending} onCancel={onDone} />
    </form>
  );
};

const noticeLine = (pkg) => `"${pkg.name}": ${formatMoney(pkg.oldPrice)} → ${formatMoney(pkg.newPrice)}`;

// priceNotices: байгууллагын админуудад мэдээлээгүй үнийн өөрчлөлттэй багцууд
const PackagesManager = ({ packages, priceNotices }) => {
  const [modal, setModal] = useState(null);
  const { errors, success, pending, submit } = useSubmit();
  const close = () => setModal(null);

  const notify = () => submit(`${API}/price-notices`, "POST");

  // Үнэ өөрчлөгдсөн бол мэдээлээгүй бүх өөрчлөлтийг нэг мэдээлэлд багтааж илгээх эсэхийг асууна
  const afterSave = async ({ priceChanged, priceNotices: notices = [], repriced }) => {
    const lines = [];
    if (repriced?.adjusted) lines.push(`${repriced.adjusted} ахиулах захиалгын барьсан дүнг шинэ үнээр дахин тооцлоо.`);
    if (repriced?.cancelled) lines.push(`${repriced.cancelled} ахиулах, бууруулах захиалга шинэ үнээр боломжгүй тул цуцлагдаж, барьсан дүн буцлаа.`);
    if (!priceChanged || !notices.length) {
      if (lines.length) window.alert(lines.join("\n"));
      return;
    }
    const message = [
      ...lines,
      lines.length ? "" : null,
      "Багцын үнийн өөрчлөлтийг байгууллагын админуудад (ORG_ADMIN) имэйлээр мэдээлэх үү?",
      "Мэдээлээгүй бүх өөрчлөлт нэг мэдээлэлд багтана:",
      ...notices.map(noticeLine),
      "",
      "Cancel дарвал дараа энэ хуудаснаас мэдээлж болно.",
    ].filter((line) => line !== null);
    if (window.confirm(message.join("\n"))) await notify();
  };

  const remove = async (pkg) => {
    const message = `"${pkg.name}" багцыг устгах уу? Худалдаж авсан байгууллагуудын багц хэвээр үлдэнэ.`;
    if (window.confirm(message)) await submit(`${API}/${pkg.id}`, "DELETE");
  };

  return (
    <div className="space-y-4">
      <Toolbar onCreate={() => setModal({ pkg: null })} createLabel="Шинэ багц" />
      <Message error={errors.form} success={success} />
      {priceNotices.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <div>
            <p className="font-medium">Байгууллагын админуудад мэдээлээгүй үнийн өөрчлөлт</p>
            {priceNotices.map((pkg) => (
              <p key={pkg.id}>{noticeLine(pkg)}</p>
            ))}
          </div>
          <Button
            variant="primary"
            disabled={pending}
            onClick={() => window.confirm("Эдгээр үнийн өөрчлөлтийг нэг имэйлээр байгууллагын админуудад мэдээлэх үү?") && notify()}
          >
            Мэдээлэх
          </Button>
        </div>
      )}
      {packages.length === 0 ? (
        <EmptyState>Багц үүсгээгүй байна</EmptyState>
      ) : (
        <Table headers={["Нэр", "Суурь үнэ", "Хугацаа", "Үйлчилгээ (тоо · задгай үнэ)", "Гэрээ", "Идэвхтэй", "Төлөв", ""]}>
          {packages.map((pkg) => (
            <tr key={pkg.id}>
              <Cell>
                <p className="font-medium text-gray-900">{pkg.name}</p>
                {pkg.description && <p className="text-xs text-gray-500">{pkg.description}</p>}
              </Cell>
              <Cell className="whitespace-nowrap font-medium">{formatMoney(pkg.basePrice)}</Cell>
              <Cell className="whitespace-nowrap text-gray-600">
                {pkg.durationDays ? `${pkg.durationDays} хоног` : "Хугацаагүй"}
              </Cell>
              <Cell className="text-gray-700">
                {pkg.items.map((item) => (
                  <p key={item.service} className="whitespace-nowrap">
                    {serviceName(item.service)}: {includesQuota(pkg.basePrice, item.quota) ? item.quota : "—"} · {formatMoney(item.unitPrice)}
                  </p>
                ))}
              </Cell>
              <Cell className="whitespace-nowrap text-xs">
                {requiresContract(pkg) ? "Шаардана" : <span className="font-medium text-green-700">Гэрээгүйд</span>}
              </Cell>
              <Cell>{pkg._count.subscriptions}</Cell>
              <Cell>
                <StatusBadge status={pkg.status} />
              </Cell>
              <Cell>
                <RowActions onEdit={() => setModal({ pkg })} onDelete={() => remove(pkg)} disabled={pending} />
              </Cell>
            </tr>
          ))}
        </Table>
      )}

      <Modal open={Boolean(modal)} onClose={close} title={modal?.pkg ? "Багц засах" : "Шинэ багц"} className="max-w-2xl">
        <PackageForm pkg={modal?.pkg} onDone={close} onSaved={afterSave} />
      </Modal>
    </div>
  );
};

export default PackagesManager;
