import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { SupplierInvoice, SupplierReturn } from "../shop/types";
import { supplierReturnableLines } from "../shop/suppliers";
import { saveSupplierReturn } from "../services/supplierInvoicesService";
import { formatEgp } from "../utils/format";
import { Button } from "./Button";
import { Field, inputCls } from "./Field";
import { Icon } from "./Icon";
import { useToast } from "./Toast";

/** Return goods from a supplier invoice: stock/capital down and supplier payable down. */
export function SupplierReturnDialog({
  open,
  invoice,
  returns,
  supplierName,
  onClose,
}: {
  open: boolean;
  invoice: SupplierInvoice | undefined;
  returns: SupplierReturn[];
  supplierName: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [qtyByKey, setQtyByKey] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const returnable = useMemo(
    () => (invoice ? supplierReturnableLines(invoice, returns) : []),
    [invoice, returns],
  );

  useEffect(() => {
    if (!open) return;
    setQtyByKey({});
    setNote("");
    setError("");
    setSaving(false);
  }, [open, invoice?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open || !invoice) return null;

  const selected = returnable
    .map((group) => {
      const raw = (qtyByKey[group.key] ?? "").trim();
      const qty = /^\d+$/.test(raw) ? Number(raw) : 0;
      return { group, qty };
    })
    .filter((item) => item.qty > 0);
  const totalPiastres = selected.reduce(
    (sum, item) => sum + item.group.unitCostPiastres * item.qty,
    0,
  );
  const priorReturned = invoice.returnedPiastres ?? 0;
  const projectedRemaining = invoice.totalPiastres - invoice.paidPiastres - priorReturned - totalPiastres;

  const fillAll = () => {
    setQtyByKey(
      Object.fromEntries(returnable.map((group) => [group.key, String(group.returnableQty)])),
    );
    setError("");
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving) return;
    if (!returnable.length) {
      setError("لا توجد كميات متبقية للإرجاع من هذه الفاتورة");
      return;
    }
    for (const group of returnable) {
      const raw = (qtyByKey[group.key] ?? "").trim();
      if (!raw || raw === "0") continue;
      if (!/^\d+$/.test(raw)) {
        setError(`كمية «${group.name}» يجب أن تكون عددًا صحيحًا`);
        return;
      }
      const qty = Number(raw);
      if (qty < 1 || qty > group.returnableQty) {
        setError(`كمية «${group.name}» يجب أن تكون من 1 إلى ${group.returnableQty}`);
        return;
      }
    }
    if (!selected.length) {
      setError("حدد كمية أكبر من صفر لصنف واحد على الأقل");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const result = await saveSupplierReturn({
        invoiceId: invoice.id,
        lines: selected.map(({ group, qty }) => ({
          productId: group.productId,
          unitCostPiastres: group.unitCostPiastres,
          qty,
        })),
        note,
      });
      toast.success(
        `تم تسجيل مرتجع فاتورة المورد رقم ${result.returnRecord.number} بقيمة ${formatEgp(result.returnRecord.totalPiastres)} — خُصم من المخزون ورأس المال والمستحق للمورد`,
      );
      onClose();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "insufficient_stock") setError("كمية المرتجع أكبر من المخزون المتاح حاليًا");
      else if (code === "return_qty_exceeded") setError("الكمية المرتجعة أكبر من الكمية المتبقية في الفاتورة");
      else if (code === "product_not_in_invoice") setError("أحد الأصناف غير موجود في هذه الفاتورة");
      else if (code === "invalid_qty") setError("كمية المرتجع غير صالحة");
      else if (code === "invalid_note") setError("الملاحظة يجب ألا تتجاوز 200 حرف");
      else if (code === "invoice_not_found") setError("الفاتورة غير موجودة");
      else setError("تعذر تسجيل المرتجع؛ حاول مرة أخرى");
    } finally {
      setSaving(false);
    }
  };

  const setQty = (key: string, value: string) => {
    setQtyByKey((current) => ({ ...current, [key]: value }));
    setError("");
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-brand/45" onClick={() => !saving && onClose()} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="supplier-return-title"
        className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-lg border border-line bg-card p-5 shadow-pop"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="supplier-return-title" className="text-lg font-extrabold">مرتجع فاتورة مورد</h2>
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
          <div className="mt-2 grid grid-cols-3 gap-2">
            <div>
              <p className="text-xs text-ink-3">الإجمالي</p>
              <p className="bidi font-extrabold">{formatEgp(invoice.totalPiastres)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-3">المدفوع</p>
              <p className="bidi font-extrabold text-pos">{formatEgp(invoice.paidPiastres)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-3">المتبقي</p>
              <p className={`bidi font-extrabold ${invoice.remainingPiastres < 0 ? "text-pos" : "text-neg"}`}>
                {invoice.remainingPiastres < 0
                  ? `رصيد دائن لك ${formatEgp(Math.abs(invoice.remainingPiastres))}`
                  : formatEgp(invoice.remainingPiastres)}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          {returnable.length === 0 ? (
            <p className="rounded-md border border-warn-line bg-warn-bg p-3 text-sm text-warn">
              تم إرجاع كل كميات هذه الفاتورة بالفعل.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-extrabold">الكميات المرتجعة</h3>
                <Button type="button" variant="secondary" className="h-9" onClick={fillAll}>
                  إرجاع كل الكمية
                </Button>
              </div>
              <ul className="divide-y divide-line overflow-hidden rounded-md border border-line" aria-label="أصناف فاتورة المورد القابلة للإرجاع">
                {returnable.map((group) => {
                  const raw = (qtyByKey[group.key] ?? "").trim();
                  const qty = /^\d+$/.test(raw) ? Number(raw) : 0;
                  return (
                    <li key={group.key} className="flex flex-wrap items-center gap-3 p-3">
                      <div className="min-w-44 flex-1">
                        <p className="text-sm font-extrabold">{group.name}</p>
                        <p dir="ltr" className="text-start font-mono text-xs text-ink-3">{group.barcode}</p>
                        <p className="mt-1 text-xs text-ink-3">
                          الكمية بالفاتورة: <span className="bidi font-bold">{group.purchasedQty}</span>
                          {" · "}مرتجع سابقًا: <span className="bidi font-bold">{group.returnedQty}</span>
                          {" · "}متاح للإرجاع: <span className="bidi font-bold text-ink-2">{group.returnableQty}</span>
                        </p>
                      </div>
                      <div className="text-end text-xs text-ink-2">
                        <p className="bidi">{formatEgp(group.unitCostPiastres)} للقطعة</p>
                        {qty > 0 && (
                          <p className="bidi mt-1 font-extrabold text-neg">
                            −{formatEgp(group.unitCostPiastres * qty)}
                          </p>
                        )}
                      </div>
                      <label className="flex items-center gap-2 text-sm font-bold">
                        الكمية
                        <input
                          type="number"
                          min={0}
                          max={group.returnableQty}
                          inputMode="numeric"
                          value={qtyByKey[group.key] ?? ""}
                          onChange={(event) => setQty(group.key, event.target.value)}
                          placeholder="0"
                          className="h-10 w-20 rounded border border-line px-2 text-center"
                          aria-label={`كمية إرجاع ${group.name}`}
                        />
                      </label>
                    </li>
                  );
                })}
              </ul>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-md bg-page p-3">
                  <p className="text-xs font-bold text-ink-3">إجمالي قيمة المرتجع</p>
                  <p className="bidi mt-1 text-xl font-extrabold text-neg">{formatEgp(totalPiastres)}</p>
                </div>
                <div className="rounded-md bg-page p-3">
                  <p className="text-xs font-bold text-ink-3">المتبقي للمورد بعد المرتجع</p>
                  <p className={`bidi mt-1 font-extrabold ${projectedRemaining < 0 ? "text-pos" : "text-ink"}`}>
                    {projectedRemaining < 0
                      ? `رصيد دائن لك ${formatEgp(Math.abs(projectedRemaining))}`
                      : formatEgp(projectedRemaining)}
                  </p>
                </div>
              </div>
            </>
          )}

          <Field label="ملاحظة (اختياري)" htmlFor="supplier-return-note">
            <input
              id="supplier-return-note"
              type="text"
              maxLength={200}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="مثال: بضاعة تالفة أو زيادة عن الطلب"
              className={inputCls}
            />
          </Field>

          {error && (
            <p role="alert" className="rounded-md border border-neg-line bg-neg-bg p-3 text-sm font-bold text-neg">
              {error}
            </p>
          )}

          <p className="rounded-md border border-warn-line bg-warn-bg p-3 text-xs font-semibold leading-relaxed text-warn">
            المرتجع يُخصم من مخزون المنتجات وبالتالي من رأس المال (قيمة المخزون)، ويُخصم من المتبقي المستحق للمورد.
            لا يؤثر على الدرج اليومي أو إجمالي المبيعات.
          </p>

          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" className="flex-1" loading={saving} disabled={!returnable.length}>
              تأكيد المرتجع
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
