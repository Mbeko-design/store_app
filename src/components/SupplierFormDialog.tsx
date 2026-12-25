import { useEffect, useState, type FormEvent } from "react";
import type { Supplier } from "../shop/types";
import { createSupplier, updateSupplier } from "../services/suppliersService";
import { Button } from "./Button";
import { Field, inputCls } from "./Field";
import { Icon } from "./Icon";
import { useToast } from "./Toast";

/** Add / edit a supplier (name + optional phone/note). */
export function SupplierFormDialog({
  open,
  supplier,
  onClose,
}: {
  open: boolean;
  /** undefined → create mode; otherwise edit mode. */
  supplier?: Supplier;
  onClose: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string; note?: string }>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(supplier?.name ?? "");
    setPhone(supplier?.phone ?? "");
    setNote(supplier?.note ?? "");
    setErrors({});
    setFormError("");
    setSaving(false);
  }, [open, supplier]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving) return;
    const trimmedName = name.trim();
    const nextErrors: { name?: string; phone?: string; note?: string } = {};
    if (!trimmedName) nextErrors.name = "اسم المورد مطلوب";
    else if (trimmedName.length > 80) nextErrors.name = "الاسم طويل جدًا (80 حرفًا كحد أقصى)";
    if (phone.trim().length > 30) nextErrors.phone = "رقم الهاتف طويل جدًا";
    if (note.trim().length > 200) nextErrors.note = "الملاحظة طويلة جدًا (200 حرف كحد أقصى)";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setFormError("");
    setSaving(true);
    try {
      if (supplier) {
        await updateSupplier(supplier.id, { name: trimmedName, phone, note });
        toast.success("تم تحديث بيانات المورد");
      } else {
        await createSupplier({ name: trimmedName, phone, note });
        toast.success("تم إضافة المورد");
      }
      onClose();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code === "duplicate_supplier") setErrors({ name: "يوجد مورد بهذا الاسم بالفعل" });
      else if (code === "invalid_supplier") setErrors({ name: "اسم المورد مطلوب وبحد أقصى 80 حرفًا" });
      else if (code === "invalid_supplier_details") setFormError("بيانات المورد غير صالحة");
      else if (code === "supplier_not_found") setFormError("المورد غير موجود");
      else setFormError("تعذر حفظ بيانات المورد");
    } finally {
      setSaving(false);
    }
  };

  const isEdit = Boolean(supplier);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-brand/45" onClick={() => !saving && onClose()} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="supplier-form-title"
        className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-lg border border-line bg-card p-5 shadow-pop"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="supplier-form-title" className="text-lg font-extrabold">
            {isEdit ? "تعديل بيانات المورد" : "إضافة مورد جديد"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="grid size-10 place-items-center rounded-md text-ink-3 hover:bg-page"
            aria-label="إغلاق"
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <Field label="اسم المورد" htmlFor="supplier-name" error={errors.name} required>
            <input
              id="supplier-name"
              type="text"
              maxLength={80}
              autoFocus
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setErrors((current) => ({ ...current, name: undefined }));
              }}
              placeholder="مثال: المورد الرئيسي"
              className={`${inputCls} ${errors.name ? "border-neg" : ""}`}
            />
          </Field>
          <Field label="رقم الهاتف (اختياري)" htmlFor="supplier-phone" error={errors.phone}>
            <input
              id="supplier-phone"
              type="text"
              inputMode="tel"
              maxLength={30}
              dir="ltr"
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                setErrors((current) => ({ ...current, phone: undefined }));
              }}
              placeholder="01xxxxxxxxx"
              className={`${inputCls} ${errors.phone ? "border-neg" : ""}`}
            />
          </Field>
          <Field label="ملاحظة (اختياري)" htmlFor="supplier-note" error={errors.note}>
            <textarea
              id="supplier-note"
              rows={3}
              maxLength={200}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                setErrors((current) => ({ ...current, note: undefined }));
              }}
              placeholder="تفاصيل إضافية عن التعامل مع المورد"
              className={`${inputCls} h-auto py-2`}
            />
          </Field>

          {formError && (
            <p role="alert" className="rounded-md border border-neg-line bg-neg-bg p-3 text-sm font-bold text-neg">
              {formError}
            </p>
          )}

          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" className="flex-1" loading={saving}>
              {isEdit ? "حفظ التعديلات" : "إضافة المورد"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
