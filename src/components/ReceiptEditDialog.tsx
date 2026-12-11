import { useEffect, useState } from "react";
import type { PaymentMethod, Product, Receipt, ShopCashAccount } from "../shop";
import { updateReceipt } from "../services/receiptsService";
import { formatEgp } from "../utils/format";
import { piastresToEgp } from "../utils/money";
import { parseAmountInput } from "../validation/money";
import { parseQty } from "../validation/shop";
import { Button } from "./Button";
import { Field } from "./Field";
import { Icon } from "./Icon";
import { useToast } from "./Toast";

type EditableLine = { productId: string; qty: string; priceEgp: string };
const METHODS: PaymentMethod[] = ["cash", "vodafone", "instapay"];

function errorText(code: string): string {
  if (code === "receipt_below_returned_qty") return "لا يمكن تقليل الكمية عن الكمية المرتجعة من هذه الفاتورة.";
  if (code === "insufficient_stock") return "المخزون الحالي لا يسمح بزيادة هذه الكمية.";
  if (code === "receipt_discount_exceeds_total") return "إجمالي الفاتورة بعد التعديل أقل من الخصم المسجل.";
  if (code === "product_archived") return "لا يمكن إضافة صنف مؤرشف إلى الفاتورة.";
  if (code === "invalid_note") return "الملاحظة يجب ألا تتجاوز 500 حرف.";
  if (code === "receipt_not_found") return "الفاتورة غير موجودة.";
  if (code === "shop_cash_account_required" || code === "shop_cash_account_unavailable") return "اختر رقمًا فعالًا من أرقام المحل لاستقبال الدفع.";
  return "تعذر حفظ تعديلات الفاتورة.";
}

export function ReceiptEditDialog({
  receipt,
  products,
  cashAccounts,
  onClose,
}: {
  receipt: Receipt;
  products: Product[];
  cashAccounts: ShopCashAccount[];
  onClose: () => void;
}) {
  const toast = useToast();
  const [lines, setLines] = useState<EditableLine[]>(() => receipt.lines.map((line) => ({
    productId: line.productId,
    qty: String(line.qty),
    priceEgp: String(piastresToEgp(line.pricePiastres)),
  })));
  const [paymentMethod, setPaymentMethod] = useState(receipt.paymentMethod);
  const [cashAccountId, setCashAccountId] = useState(receipt.cashAccountId ?? "");
  const [note, setNote] = useState(receipt.note ?? "");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [saving, onClose]);

  const availableProducts = products.filter(
    (product) => !product.archivedAtIso && !lines.some((line) => line.productId === product.id),
  );
  const cashAccountOptions = cashAccounts.filter(
    (account) => account.provider === paymentMethod &&
      (!account.archivedAtIso || account.id === receipt.cashAccountId),
  );
  const displayName = (productId: string) =>
    receipt.lines.find((line) => line.productId === productId)?.name ??
    products.find((product) => product.id === productId)?.name ??
    "صنف غير موجود";
  const parsedPreview = lines.map((line) => ({
    qty: parseQty(line.qty),
    price: parseAmountInput(line.priceEgp),
  }));
  const previewSubtotalCandidate = parsedPreview.every(({ qty, price }) =>
    qty.ok && qty.qty > 0 && price.ok && Number.isSafeInteger(qty.qty * price.piastres),
  )
    ? parsedPreview.reduce((sum, { qty, price }) => {
        if (!qty.ok || !price.ok) return sum;
        return sum + qty.qty * price.piastres;
      }, 0)
    : undefined;
  const previewSubtotal = previewSubtotalCandidate !== undefined && Number.isSafeInteger(previewSubtotalCandidate)
    ? previewSubtotalCandidate
    : undefined;
  const originalSubtotal = receipt.subtotalPiastres ??
    receipt.lines.reduce((sum, line) => sum + line.pricePiastres * line.qty, 0);
  const retainedDiscount = receipt.discountPiastres ??
    Math.max(0, originalSubtotal - receipt.totalPiastres);
  const previewTotal = previewSubtotal !== undefined && retainedDiscount <= previewSubtotal
    ? previewSubtotal - retainedDiscount
    : undefined;

  const addProduct = () => {
    const product = availableProducts.find((item) => item.id === selectedProductId);
    if (!product) return;
    setLines((current) => [...current, {
      productId: product.id,
      qty: "1",
      priceEgp: String(piastresToEgp(product.pricePiastres)),
    }]);
    setSelectedProductId("");
    setError("");
  };

  const updateLine = (productId: string, patch: Partial<EditableLine>) => {
    setLines((current) => current.map((line) =>
      line.productId === productId ? { ...line, ...patch } : line,
    ));
    setError("");
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (paymentMethod !== "cash" && !cashAccountOptions.some((account) => account.id === cashAccountId)) {
      setError("اختر رقمًا فعالًا من أرقام المحل لاستقبال الدفع.");
      return;
    }
    const parsedLines: Array<{ productId: string; qty: number; pricePiastres: number }> = [];
    for (const line of lines) {
      const qty = parseQty(line.qty);
      const price = parseAmountInput(line.priceEgp);
      if (!qty.ok || qty.qty < 1) {
        setError(`أدخل كمية صحيحة للصنف «${displayName(line.productId)}»`);
        return;
      }
      if (!price.ok) {
        setError(price.error);
        return;
      }
      parsedLines.push({ productId: line.productId, qty: qty.qty, pricePiastres: price.piastres });
    }

    setSaving(true);
    setError("");
    try {
      await updateReceipt({
        receiptId: receipt.id,
        lines: parsedLines,
        paymentMethod,
        ...(paymentMethod !== "cash" ? { cashAccountId } : {}),
        note,
      });
      toast.success(`تم تحديث الفاتورة رقم ${receipt.number}`);
      onClose();
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "";
      setError(errorText(code));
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
        aria-labelledby="receipt-edit-title"
        className="relative max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-lg border border-line bg-card p-5 shadow-pop"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="receipt-edit-title" className="text-lg font-extrabold">تعديل الفاتورة #{receipt.number}</h2>
            <p className="mt-1 text-xs text-ink-3">تحديث المنتجات ينعكس على المخزون والتقارير. الخصم المسجل يبقى كما هو.</p>
          </div>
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
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <label htmlFor="edit-add-product" className="mb-2 block text-sm font-bold text-ink-2">إضافة صنف</label>
              <select
                id="edit-add-product"
                value={selectedProductId}
                onChange={(event) => setSelectedProductId(event.target.value)}
                className="h-11 w-full rounded-md border border-line bg-card px-3 text-base text-ink"
              >
                <option value="">اختر منتجًا</option>
                {availableProducts.map((product) => (
                  <option key={product.id} value={product.id}>{product.name} · {formatEgp(product.pricePiastres)}</option>
                ))}
              </select>
            </div>
            <Button type="button" variant="secondary" onClick={addProduct} disabled={!selectedProductId}>
              <Icon name="plus" size={16} />
              إضافة
            </Button>
          </div>

          <div className="space-y-3">
            {lines.map((line) => (
              <div key={line.productId} className="grid gap-3 rounded-md border border-line p-3 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_auto] sm:items-end">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{displayName(line.productId)}</p>
                  <p dir="ltr" className="text-start font-mono text-xs text-ink-3">
                    {receipt.lines.find((item) => item.productId === line.productId)?.barcode ??
                      products.find((item) => item.id === line.productId)?.barcode}
                  </p>
                </div>
                <label className="text-sm font-bold">
                  الكمية
                  <input
                    type="text"
                    inputMode="numeric"
                    value={line.qty}
                    onChange={(event) => updateLine(line.productId, { qty: event.target.value })}
                    className="mt-1 h-10 w-full rounded border border-line px-2 text-center font-normal"
                  />
                </label>
                <label className="text-sm font-bold">
                  سعر الوحدة بالجنيه
                  <input
                    type="text"
                    inputMode="decimal"
                    value={line.priceEgp}
                    onChange={(event) => updateLine(line.productId, { priceEgp: event.target.value })}
                    className="mt-1 h-10 w-full rounded border border-line px-2 font-normal"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setLines((current) => current.filter((item) => item.productId !== line.productId));
                    setError("");
                  }}
                  className="grid size-10 place-items-center rounded-md text-neg hover:bg-neg-bg"
                  aria-label={`حذف ${displayName(line.productId)} من الفاتورة`}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1 border-t border-line pt-3 text-sm">
            <div className="flex justify-between gap-3">
              <span>الإجمالي قبل الخصم</span>
              <span className="bidi">{previewSubtotal === undefined ? "—" : formatEgp(previewSubtotal)}</span>
            </div>
            {retainedDiscount > 0 && (
              <div className="flex justify-between gap-3 text-ink-2">
                <span>الخصم المحفوظ</span>
                <span className="bidi">−{formatEgp(retainedDiscount)}</span>
              </div>
            )}
            <div className="flex justify-between gap-3 font-extrabold">
              <span>الإجمالي بعد التعديل</span>
              <span className="bidi">{previewTotal === undefined ? "راجع الأسعار والكميات" : formatEgp(previewTotal)}</span>
            </div>
          </div>

          <div>
            <span className="mb-2 block text-sm font-bold text-ink-2">طريقة الدفع</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {METHODS.map((method) => (
                <button
                  key={method}
                  type="button"
                  aria-pressed={paymentMethod === method}
                  onClick={() => {
                    setPaymentMethod(method);
                    if (method === "cash") {
                      setCashAccountId("");
                    } else if (!cashAccounts.some((account) => account.id === cashAccountId && account.provider === method && !account.archivedAtIso)) {
                      setCashAccountId(cashAccounts.find((account) => account.provider === method && !account.archivedAtIso)?.id ?? "");
                    }
                  }}
                  className={`h-11 rounded-md border-2 text-sm font-bold ${
                    paymentMethod === method ? "border-brand bg-brand/8 text-brand" : "border-line text-ink-2"
                  }`}
                >
                  {method === "cash" ? "نقدًا" : method === "vodafone" ? "فودافون كاش" : "إنستا باي"}
                </button>
              ))}
            </div>
            {paymentMethod !== "cash" && (
              <Field label="رقم المحل المستلم" htmlFor="edit-receipt-cash-account" required>
                <select id="edit-receipt-cash-account" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} className="mt-2 h-11 w-full rounded-md border border-line bg-card px-3 text-base text-ink">
                  <option value="">اختر رقمًا</option>
                  {cashAccountOptions.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.phone}</option>)}
                </select>
              </Field>
            )}
          </div>

          <div>
            <label htmlFor="edit-receipt-note" className="mb-2 block text-sm font-bold text-ink-2">ملاحظة الفاتورة</label>
            <textarea
              id="edit-receipt-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
              rows={3}
              className="w-full rounded-md border border-line bg-card px-3 py-2 text-base text-ink"
            />
          </div>

          {error && <p role="alert" className="rounded-md border border-neg-line bg-neg-bg p-3 text-sm font-bold text-neg">{error}</p>}
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>إلغاء</Button>
            <Button type="submit" variant="primary" loading={saving}>حفظ التعديلات</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
