import { useEffect, useState } from "react";
import { useProducts, useSuppliers } from "../hooks/useShop";
import { findByBarcode } from "../services/productsService";
import { saveSupplierInvoice, type SupplierInvoiceLineInput } from "../services/supplierInvoicesService";
import { parseAmountInput } from "../validation/money";
import { normalizeBarcode } from "../validation/shop";
import { piastresToEgp } from "../utils/money";
import { formatEgp } from "../utils/format";
import { Button } from "./Button";
import { BarcodeInput } from "./BarcodeInput";
import { Field, inputCls } from "./Field";
import { Icon } from "./Icon";
import { useToast } from "./Toast";

interface InvoiceLineState {
  productId: string;
  barcode: string;
  name: string;
  priceEgp: string;
  qty: string;
  costEgp: string;
}

const emptyLine = (): InvoiceLineState => ({
  productId: "",
  barcode: "",
  name: "",
  priceEgp: "",
  qty: "1",
  costEgp: "",
});

export function SupplierInvoiceDialog({
  open,
  supplierId,
  onClose,
}: {
  open: boolean;
  /** When opened from a supplier page, the invoice is locked to that supplier. */
  supplierId?: string;
  onClose: () => void;
}) {
  const products = useProducts() ?? [];
  const suppliers = useSuppliers() ?? [];
  const toast = useToast();
  const [supplierName, setSupplierName] = useState("");
  const [reference, setReference] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [paidEgp, setPaidEgp] = useState("0");
  const [lines, setLines] = useState<InvoiceLineState[]>([emptyLine()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSupplierName("");
    setReference("");
    setDueDate("");
    setPaidEgp("0");
    setLines([emptyLine()]);
    setSaving(false);
    setError("");
  }, [open]);

  if (!open) return null;

  const lockedSupplier = supplierId ? suppliers.find((supplier) => supplier.id === supplierId) : undefined;

  const updateLine = (index: number, patch: Partial<InvoiceLineState>) => {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
    setError("");
  };

  const scanBarcode = async (index: number, rawBarcode: string) => {
    const barcode = normalizeBarcode(rawBarcode);
    const product = products.find((item) => item.barcode === barcode) ?? await findByBarcode(barcode);
    updateLine(index, {
      barcode,
      productId: product?.id ?? "",
      name: product?.name ?? "",
      priceEgp: "",
      costEgp: product?.costPiastres ? String(piastresToEgp(product.costPiastres)) : "",
    });
  };

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (saving) return;
    if (!supplierId && !supplierName.trim()) {
      setError("اسم المورد مطلوب");
      return;
    }

    const parsedLines: SupplierInvoiceLineInput[] = [];
    for (const line of lines) {
      if (!/^\d+$/.test(line.qty.trim()) || Number(line.qty) < 1) {
        setError("الكمية يجب أن تكون عددًا صحيحًا أكبر من صفر");
        return;
      }
      const cost = parseAmountInput(line.costEgp);
      if (!cost.ok) {
        setError(cost.error);
        return;
      }

      const barcode = normalizeBarcode(line.barcode);
      const matchedProduct = barcode
        ? (products.find((item) => item.barcode === barcode) ?? await findByBarcode(barcode))
        : line.productId
          ? products.find((item) => item.id === line.productId)
          : undefined;
      if (matchedProduct?.archivedAtIso) {
        setError("هذا المنتج مؤرشف؛ أعد تفعيله من المنتجات قبل إضافته للفاتورة");
        return;
      }
      if (matchedProduct && cost.piastres > matchedProduct.pricePiastres) {
        setError(`سعر الجملة (${formatEgp(cost.piastres)}) لا يمكن أن يكون أعلى من سعر بيع المنتج «${matchedProduct.name}» (${formatEgp(matchedProduct.pricePiastres)})`);
        return;
      }
      const productId = matchedProduct?.id ?? line.productId;
      if (productId) {
        parsedLines.push({ productId, barcode, qty: Number(line.qty), unitCostPiastres: cost.piastres });
        continue;
      }

      const name = line.name.trim();
      if (!name || name.length > 60) {
        setError("أدخل اسم المنتج الجديد (بحد أقصى 60 حرفًا)");
        return;
      }
      const price = parseAmountInput(line.priceEgp);
      if (!price.ok) {
        setError(`سعر بيع المنتج الجديد: ${price.error}`);
        return;
      }
      if (cost.piastres > price.piastres) {
        setError("سعر الجملة لا يمكن أن يكون أعلى من سعر البيع");
        return;
      }
      parsedLines.push({
        barcode,
        name,
        pricePiastres: price.piastres,
        qty: Number(line.qty),
        unitCostPiastres: cost.piastres,
      });
    }

    let paidPiastres = 0;
    const paidTrimmed = paidEgp.trim();
    const normalizedPaid = paidTrimmed
      .replace(/[٠١٢٣٤٥٦٧٨٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/[۰۱۲۳۴۵۶۷۸۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
      .replace(/[٬,.\s٫]/g, "");
    if (normalizedPaid && normalizedPaid !== "0") {
      const paid = parseAmountInput(paidTrimmed);
      if (!paid.ok) {
        setError(paid.error);
        return;
      }
      paidPiastres = paid.piastres;
    } else if (paidTrimmed && !/^[\d٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹.,\s٫٬]+$/.test(paidTrimmed)) {
      setError("أدخل المبلغ المدفوع بصورة صحيحة");
      return;
    }

    setSaving(true);
    try {
      const dueDateIso = dueDate ? new Date(`${dueDate}T12:00:00`).toISOString() : undefined;
      await saveSupplierInvoice({
        ...(supplierId ? { supplierId } : { supplierName }),
        reference,
        ...(dueDateIso ? { dueDateIso } : {}),
        lines: parsedLines,
        paidPiastres,
      });
      toast.success("تم تسجيل فاتورة المورد وإدخال الكميات للمخزون");
      onClose();
    } catch (err) {
      if (err instanceof Error && err.message === "paid_exceeds_total") {
        setError("المبلغ المدفوع أكبر من إجمالي الفاتورة");
      } else if (err instanceof Error && err.message === "cost_exceeds_price") {
        setError("سعر الجملة لا يمكن أن يكون أعلى من سعر البيع");
      } else if (err instanceof Error && err.message === "invalid_due_date") {
        setError("تاريخ الاستحقاق غير صالح");
      } else if (err instanceof Error && err.message === "invalid_supplier") {
        setError("اسم المورد مطلوب وبحد أقصى 80 حرفًا");
      } else if (err instanceof Error && err.message === "supplier_not_found") {
        setError("المورد غير موجود");
      } else if (err instanceof Error && err.message === "invalid_barcode") {
        setError("الباركود غير صالح أو مخصص لكوبونات الخصم");
      } else if (err instanceof Error && err.message === "duplicate_barcode") {
        setError("هذا الباركود مسجل لمنتج آخر");
      } else if (err instanceof Error && err.message === "product_archived") {
        setError("هذا المنتج مؤرشف؛ أعد تفعيله من المنتجات قبل إضافته للفاتورة");
      } else if (err instanceof Error && err.message === "invalid_product_name") {
        setError("اسم المنتج الجديد مطلوب وبحد أقصى 60 حرفًا");
      } else if (err instanceof Error && err.message === "invalid_product_price") {
        setError("سعر بيع المنتج الجديد يجب أن يكون أكبر من صفر");
      } else {
        toast.error("تعذر تسجيل فاتورة المورد");
      }
    } finally {
      setSaving(false);
    }
  };

  const estimatedTotal = lines.reduce((sum, line) => {
    const qty = Number(line.qty);
    const cost = parseAmountInput(line.costEgp);
    if (!/^\d+$/.test(line.qty.trim()) || qty < 1 || !cost.ok) return sum;
    return sum + cost.piastres * qty;
  }, 0);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-brand/45" onClick={() => !saving && onClose()} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="supplier-invoice-title"
        className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-lg border border-line bg-card p-5 shadow-pop"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="supplier-invoice-title" className="text-lg font-extrabold">فاتورة مورد جديدة</h2>
          <button type="button" onClick={onClose} disabled={saving} className="grid size-10 place-items-center rounded-md text-ink-3 hover:bg-page" aria-label="إغلاق">
            <Icon name="close" size={20} />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {supplierId ? (
              <Field label="المورد" htmlFor="invoice-supplier">
                <p
                  id="invoice-supplier"
                  className="flex h-11 items-center rounded-md border border-line bg-page px-3 text-sm font-bold text-ink-2"
                >
                  {lockedSupplier?.name ?? "المورد"}
                </p>
              </Field>
            ) : (
              <Field label="اسم المورد" htmlFor="invoice-supplier" hint="اختر موردًا موجودًا أو اكتب اسم مورد جديد" required>
                <input
                  id="invoice-supplier"
                  list="invoice-supplier-options"
                  value={supplierName}
                  maxLength={80}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="اسم المورد"
                  className={inputCls}
                />
                <datalist id="invoice-supplier-options">
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.name} />
                  ))}
                </datalist>
              </Field>
            )}
            <Field label="رقم فاتورة المورد (اختياري)" htmlFor="invoice-reference">
              <input id="invoice-reference" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="مثال: INV-1024" className={inputCls} />
            </Field>
            <Field
              label="تاريخ الاستحقاق (اختياري)"
              htmlFor="invoice-due-date"
              hint="للمبالغ المؤجلة التي تُسدَّد بعد فترة — اتركه فارغًا إن لم يوجد تاريخ محدد"
            >
              <input
                id="invoice-due-date"
                type="date"
                dir="ltr"
                value={dueDate}
                onChange={(e) => { setDueDate(e.target.value); setError(""); }}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold">المنتجات</h3>
              <Button type="button" variant="secondary" className="h-9" onClick={() => setLines((current) => [...current, emptyLine()])}>
                <Icon name="plus" size={14} />
                إضافة منتج
              </Button>
            </div>
            <p className="text-sm text-ink-3">امسح الباركود ثم Enter: المنتج الموجود سيُضاف إليه المخزون تلقائيًا، وغير المسجل يمكنك تسجيله من هنا.</p>

            {lines.map((line, index) => (
              <div key={index} className="grid gap-2 rounded-md border border-line p-3 sm:grid-cols-[1fr_90px_120px_40px]">
                <div className="space-y-2">
                  <BarcodeInput
                    id={`invoice-barcode-${index}`}
                    label="باركود المنتج"
                    hint="امسح الباركود ثم Enter للتعرف على المنتج الموجود"
                    value={line.barcode}
                    onValueChange={(barcode) => updateLine(index, {
                      barcode,
                      productId: "",
                      name: "",
                      priceEgp: "",
                      costEgp: "",
                    })}
                    onScan={(barcode) => {
                      void scanBarcode(index, barcode).catch(() => {
                        setError("تعذر البحث عن الباركود؛ حاول مرة أخرى");
                      });
                    }}
                    clearOnScan={false}
                  />
                  {line.productId ? (
                    <p className="rounded-md bg-pos-bg px-3 py-2 text-sm font-bold text-pos">
                      منتج موجود: {line.name} — ستُضاف الكمية للمخزون
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label="اسم المنتج الجديد" htmlFor={`invoice-product-name-${index}`} required>
                        <input
                          id={`invoice-product-name-${index}`}
                          value={line.name}
                          maxLength={60}
                          onChange={(e) => updateLine(index, { name: e.target.value })}
                          placeholder="اسم المنتج"
                          className={inputCls}
                        />
                      </Field>
                      <Field label="سعر البيع" htmlFor={`invoice-product-price-${index}`} required>
                        <input
                          id={`invoice-product-price-${index}`}
                          type="text"
                          inputMode="decimal"
                          value={line.priceEgp}
                          onChange={(e) => updateLine(index, { priceEgp: e.target.value })}
                          placeholder="جنيه"
                          className={inputCls}
                        />
                      </Field>
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink-2">الكمية</label>
                  <input type="text" inputMode="numeric" value={line.qty} onChange={(e) => updateLine(index, { qty: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink-2">سعر الجملة</label>
                  <input type="text" inputMode="decimal" value={line.costEgp} onChange={(e) => updateLine(index, { costEgp: e.target.value })} placeholder="جنيه" className={inputCls} />
                </div>
                <Button type="button" variant="quiet" className="mt-6 h-11 px-2" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((_, i) => i !== index))} aria-label="حذف سطر المنتج">
                  <Icon name="trash" size={15} />
                </Button>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-md bg-page p-3">
              <p className="text-xs font-bold text-ink-3">إجمالي الفاتورة</p>
              <p className="mt-1 bidi text-xl font-extrabold">{formatEgp(estimatedTotal)}</p>
            </div>
            <Field
              label="المبلغ المدفوع الآن"
              htmlFor="invoice-paid"
              hint="اتركه 0 إذا كانت الفاتورة آجلة — أي مبلغ مدفوع الآن يُخصم من الدرج اليومي"
            >
              <input id="invoice-paid" type="text" inputMode="decimal" value={paidEgp} onChange={(e) => { setPaidEgp(e.target.value); setError(""); }} className={inputCls} />
            </Field>
          </div>

          {error && <p role="alert" className="rounded-md border border-neg-line bg-neg-bg p-3 text-sm font-bold text-neg">{error}</p>}

          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>إلغاء</Button>
            <Button type="submit" variant="primary" className="flex-1" loading={saving}>حفظ الفاتورة</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
