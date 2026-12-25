import { useEffect, useState, type FormEvent } from "react";
import type { SupplierInvoice } from "../shop/types";
import { recordSupplierPayment } from "../services/suppliersService";
import { parseAmountInput } from "../validation/money";
import { formatEgp } from "../utils/format";
import { piastresToEgp } from "../utils/money";
import { Button } from "./Button";
import { Field, inputCls } from "./Field";
import { Icon } from "./Icon";
import { useToast } from "./Toast";

/** Record a (possibly deferred) payment against a supplier invoice — deducted from today's drawer. */
export function SupplierPaymentDialog({
  open,
  invoice,
  supplierName,
  onClose,
}: {
  open: boolean;
  invoice: SupplierInvoice | undefined;
  supplierName: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [amountEgp, setAmountEgp] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAmountEgp(invoice ? String(piastresToEgp(invoice.remainingPiastres)) : "");
    setNote("");
    setError("");
    setSaving(false);
  }, [open, invoice]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open || !invoice) return null;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving) return;
    const parsed = parseAmountInput(amountEgp);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (parsed.piastres <= 0) {
      setError("المبلغ يجب أن يكون أكبر من صفر");
      return;
    }
    if (parsed.piastres > invoice.remainingPiastres) {
      setError(`المبلغ أكبر من المتبقي (${formatEgp(invoice.remainingPiastres)})`);
      return;
    }
    setError("");
    setSaving(true);
    try {
      await recordSupplierPayment({
        invoiceId: invoice.id,
        amountPiastres: parsed.piastres,
        note,
      });
      toast.success("تم تسجيل الدفعة للمورد وسيتم خصمها من الدرج اليومي");
      onClose();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "payment_exceeds_remaining") setError("المبلغ أكبر من المتبقي على الفاتورة");
      else if (code === "invoice_already_paid") setError("هذه الفاتورة مسددة بالكامل");
      else if (code === "invoice_not_found") setError("الفاتورة غير موجودة");
      else if (code === "invalid_payment_amount") setError("المبلغ غير صالح");
      else setError("تعذر تسجيل الدفعة؛ حاول مرة أخرى");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-brand/45" onClick={() => !saving && onClose()} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="supplier-payment-title"
        className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-lg border border-line bg-card p-5 shadow-pop"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="supplier-payment-title" className="text-lg font-extrabold">سداد دفعة للمورد</h2>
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

        <div className="mt-4 space-y-1 rounded-md bg-page p-3 text-sm">
          <p className="font-bold">{supplierName}</p>
          <p className="text-ink-3">
            فاتورة <span className="bidi">#{invoice.number}</span>
            {invoice.reference ? ` · ${invoice.reference}` : ""}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <p className="text-xs text-ink-3">المتبقي</p>
              <p className="bidi font-extrabold text-neg">{formatEgp(invoice.remainingPiastres)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-3">إجمالي الفاتورة</p>
              <p className="bidi font-extrabold">{formatEgp(invoice.totalPiastres)}</p>
            </div>
          </div>
        </div>

        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <Field
            label="المبلغ المدفوع"
            htmlFor="supplier-payment-amount"
            hint="بالجنيه — يُخصم من الدرج اليومي بتاريخ اليوم"
            required
          >
            <input
              id="supplier-payment-amount"
              type="text"
              inputMode="decimal"
              autoFocus
              value={amountEgp}
              onChange={(event) => {
                setAmountEgp(event.target.value);
                setError("");
              }}
              className={`${inputCls} ${error ? "border-neg" : ""}`}
            />
          </Field>
          <Field label="ملاحظة (اختياري)" htmlFor="supplier-payment-note">
            <input
              id="supplier-payment-note"
              type="text"
              maxLength={200}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="مثال: دفعة متأخرة بعد الميعاد"
              className={inputCls}
            />
          </Field>

          {error && (
            <p role="alert" className="rounded-md border border-neg-line bg-neg-bg p-3 text-sm font-bold text-neg">
              {error}
            </p>
          )}

          <p className="rounded-md border border-warn-line bg-warn-bg p-3 text-xs font-semibold leading-relaxed text-warn">
            المبلغ المسدد يُخصم من الدرج اليومي فقط، ولا يُخصم من إجمالي المبيعات.
          </p>

          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" className="flex-1" loading={saving}>
              تأكيد الدفع
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
