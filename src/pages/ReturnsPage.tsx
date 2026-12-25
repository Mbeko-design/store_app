import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { BarcodeInput } from "../components/BarcodeInput";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icon";
import { PaymentBadge } from "../components/ShopBadges";
import { LoadingBlock, SkeletonList } from "../components/Skeleton";
import { useToast } from "../components/Toast";
import { useLoading } from "../hooks/useData";
import { useShopCashAccounts, useShopView } from "../hooks/useShop";
import {
  PAYMENT_LABEL,
  discountForReturnedQuantity,
  returnableQuantityForReceipt,
  returnsInRange,
  todayRange,
  type PaymentMethod,
  type Receipt,
  type ReceiptLine,
  type SaleReturn,
} from "../shop";
import { normalizeBarcode } from "../validation/shop";
import {
  excludeLegacyReturnFromReports,
  linkLegacyReturn,
  saveReturn,
} from "../services/returnsService";
import { localMonthRange } from "../utils/dates";
import { formatDateTime, formatEgp } from "../utils/format";

type Period = "today" | "month" | "custom" | "all";
type MethodFilter = "all" | PaymentMethod;
type LookupMode = "invoice" | "product";
type DraftLine = { line: ReceiptLine; qty: number };

const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "today", label: "اليوم" },
  { id: "month", label: "هذا الشهر" },
  { id: "custom", label: "فترة محددة" },
  { id: "all", label: "الكل" },
];
const METHODS: Array<{ id: MethodFilter; label: string }> = [
  { id: "all", label: "كل الطرق" },
  { id: "cash", label: "نقدًا" },
  { id: "vodafone", label: "فودافون كاش" },
  { id: "instapay", label: "إنستا باي" },
];
const RETURN_METHODS: PaymentMethod[] = ["cash", "vodafone", "instapay"];

function dateInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function filteredByPeriod(records: SaleReturn[], period: Period, fromDate: string, toDate: string): SaleReturn[] {
  if (period === "today") {
    const { start, end } = todayRange();
    return returnsInRange(records, start, end);
  }
  if (period === "month") {
    const { start, end } = localMonthRange();
    return returnsInRange(records, start, end);
  }
  if (period !== "custom") return records;
  if (fromDate && toDate && fromDate > toDate) return [];
  const start = fromDate ? new Date(`${fromDate}T00:00:00`) : undefined;
  const end = toDate ? new Date(`${toDate}T00:00:00`) : undefined;
  if (end) end.setDate(end.getDate() + 1);
  return records.filter((record) => {
    const time = Date.parse(record.createdAtIso);
    return (!start || time >= start.getTime()) && (!end || time < end.getTime());
  });
}

export function ReturnsPage() {
  const view = useShopView();
  const cashAccounts = useShopCashAccounts(true) ?? [];
  const loading = useLoading(view);
  const toast = useToast();
  const scanRef = useRef<HTMLInputElement>(null);
  const [period, setPeriod] = useState<Period>("today");
  const [methodFilter, setMethodFilter] = useState<MethodFilter>("all");
  const [fromDate, setFromDate] = useState(() => dateInputValue(new Date()));
  const [toDate, setToDate] = useState(() => dateInputValue(new Date()));
  const [receiptId, setReceiptId] = useState("");
  const [lookupMode, setLookupMode] = useState<LookupMode>("invoice");
  const [invoiceNumberQuery, setInvoiceNumberQuery] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [cashAccountId, setCashAccountId] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [linkingReturnId, setLinkingReturnId] = useState("");
  const [legacyReceiptId, setLegacyReceiptId] = useState("");
  const [confirmingExcludeReturnId, setConfirmingExcludeReturnId] = useState("");
  const [processingReturnId, setProcessingReturnId] = useState("");

  const sourceReceipt = view?.receipts.find((receipt) => receipt.id === receiptId);
  const availableCashAccounts = cashAccounts.filter(
    (account) => account.provider === method &&
      (!account.archivedAtIso || account.id === sourceReceipt?.cashAccountId),
  );
  const remainingFor = (productId: string) =>
    sourceReceipt
      ? returnableQuantityForReceipt(sourceReceipt.id, productId, view?.receipts ?? [], view?.returns ?? [])
      : 0;
  const discountForDraftLine = (productId: string, qty: number) => {
    if (!sourceReceipt) return 0;
    const alreadyReturnedQty = (view?.returns ?? [])
      .filter((record) => record.receiptId === sourceReceipt.id)
      .reduce(
        (sum, record) => sum + record.lines.reduce(
          (lineSum, line) => lineSum + (line.productId === productId ? line.qty : 0),
          0,
        ),
        0,
      );
    return discountForReturnedQuantity(sourceReceipt, productId, alreadyReturnedQty, qty);
  };
  const returnLineTotal = (line: ReceiptLine, qty: number) =>
    line.pricePiastres * qty - discountForDraftLine(line.productId, qty);

  const searchResults = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    if (!value || !sourceReceipt) return [];
    return sourceReceipt.lines
      .filter((line) =>
        (line.name.toLocaleLowerCase().includes(value) || line.barcode.toLocaleLowerCase().startsWith(value)) &&
        remainingFor(line.productId) > (draft.find((item) => item.line.productId === line.productId)?.qty ?? 0),
      )
      .slice(0, 8);
  }, [query, sourceReceipt, view, draft]);

  const parsedInvoiceNumber = useMemo(() => {
    const digits = invoiceNumberQuery
      .trim()
      .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[^\d]/g, "");
    return digits ? Number(digits) : null;
  }, [invoiceNumberQuery]);

  const invoiceNumberMatch = useMemo(
    () => parsedInvoiceNumber !== null
      ? view?.receipts.find((receipt) => receipt.number === parsedInvoiceNumber)
      : undefined,
    [parsedInvoiceNumber, view],
  );

  const productInvoiceMatches = useMemo(() => {
    if (!view) return [];
    const raw = productQuery.trim();
    if (!raw) return [];
    const normalized = normalizeBarcode(raw).toLocaleLowerCase();
    const lower = raw.toLocaleLowerCase();
    const matched: Array<{ receipt: Receipt; line: ReceiptLine; remaining: number }> = [];
    for (const receipt of view.receipts) {
      const line = receipt.lines.find((item) =>
        normalizeBarcode(item.barcode).toLocaleLowerCase() === normalized ||
        item.name.toLocaleLowerCase().includes(lower),
      );
      if (!line) continue;
      matched.push({
        receipt,
        line,
        remaining: returnableQuantityForReceipt(receipt.id, line.productId, view.receipts, view.returns),
      });
    }
    return matched
      .sort((left, right) => Date.parse(right.receipt.createdAtIso) - Date.parse(left.receipt.createdAtIso))
      .slice(0, 30);
  }, [productQuery, view]);

  const selectReceipt = (receipt: Receipt, initialLine?: ReceiptLine) => {
    setReceiptId(receipt.id);
    setMethod(receipt.paymentMethod);
    setCashAccountId(receipt.cashAccountId ?? cashAccounts.find(
      (account) => account.provider === receipt.paymentMethod && !account.archivedAtIso,
    )?.id ?? "");
    setQuery("");
    setNote("");
    setError(undefined);
    if (initialLine) {
      const remaining = returnableQuantityForReceipt(receipt.id, initialLine.productId, view?.receipts ?? [], view?.returns ?? []);
      setDraft(remaining > 0 ? [{ line: initialLine, qty: 1 }] : []);
    } else {
      setDraft([]);
    }
  };

  const clearReceiptSelection = () => {
    setReceiptId("");
    setDraft([]);
    setQuery("");
    setNote("");
    setError(undefined);
    setProductQuery("");
    setInvoiceNumberQuery("");
    setMethod("cash");
    setCashAccountId("");
  };

  const visibleReturns = useMemo(() => {
    if (!view) return [];
    const filtered = filteredByPeriod(view.returns, period, fromDate, toDate);
    return methodFilter === "all" ? filtered : filtered.filter((record) => record.paymentMethod === methodFilter);
  }, [view, period, fromDate, toDate, methodFilter]);

  const total = draft.reduce((sum, item) => sum + returnLineTotal(item.line, item.qty), 0);
  const chipCls = (active: boolean) =>
    `h-9 rounded-md px-4 text-sm font-bold transition-colors ${active ? "bg-brand text-white" : "text-ink-2 hover:bg-page"}`;

  const addLine = (line: ReceiptLine) => {
    if (!sourceReceipt) {
      setError("اختر فاتورة البيع الأصلية أولًا");
      return;
    }
    setError(undefined);
    const currentQty = draft.find((item) => item.line.productId === line.productId)?.qty ?? 0;
    if (currentQty >= remainingFor(line.productId)) {
      setError(`لا يمكن إرجاع كمية أكبر من المتبقية في الفاتورة للصنف «${line.name}»`);
      return;
    }
    const existing = draft.find((item) => item.line.productId === line.productId);
    setDraft(existing
      ? draft.map((item) => item.line.productId === line.productId ? { ...item, qty: item.qty + 1 } : item)
      : [...draft, { line, qty: 1 }]);
    setQuery("");
    requestAnimationFrame(() => scanRef.current?.focus());
  };

  const onScan = (value: string) => {
    const normalized = value.trim().toLocaleLowerCase();
    if (!sourceReceipt) {
      setError("اختر فاتورة البيع الأصلية أولًا؛ لا يمكن تسجيل مرتجع دونها");
      return;
    }
    const exact = sourceReceipt.lines.find((line) => line.barcode.toLocaleLowerCase() === normalized);
    if (exact) {
      addLine(exact);
      return;
    }
    const exactName = searchResults.find((line) => line.name.toLocaleLowerCase() === normalized);
    if (exactName) {
      addLine(exactName);
      return;
    }
    if (!searchResults.length) setError("لا يوجد صنف قابل للإرجاع بهذا الاسم أو الباركود");
  };

  const updateQty = (line: ReceiptLine, raw: string) => {
    const qty = Number(raw);
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > remainingFor(line.productId)) {
      setError(`الكمية يجب أن تكون من 1 إلى ${remainingFor(line.productId)} للصنف «${line.name}»`);
      return;
    }
    setError(undefined);
    setDraft((current) => current.map((item) => item.line.productId === line.productId ? { ...item, qty } : item));
  };

  const submit = async () => {
    if (saving || draft.length === 0) return;
    if (method !== "cash" && !cashAccounts.some((account) => account.id === cashAccountId && account.provider === method)) {
      setError("اختر رقم المحل الذي سيرد منه المبلغ");
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      const record = await saveReturn({
        receiptId: sourceReceipt?.id ?? "",
        lines: draft.map(({ line, qty }) => ({ productId: line.productId, qty })),
        paymentMethod: method,
        ...(method !== "cash" ? { cashAccountId } : {}),
        note,
      });
      setDraft([]);
      setNote("");
      toast.success(`تم تسجيل المرتجع رقم ${record.number} بإجمالي ${formatEgp(record.totalPiastres)}`);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "";
      if (code === "return_qty_exceeded") {
        setError("الكمية المرتجعة تجاوزت الكمية المتبقية في فاتورة البيع بعد المرتجعات السابقة.");
      } else if (code === "source_receipt_missing") {
        setError("فاتورة البيع الأصلية غير موجودة؛ أُلغي المرتجع ولم يتغير إجمالي المبيعات.");
      } else if (code === "product_not_in_source_receipt") {
        setError("الصنف غير موجود في فاتورة البيع المختارة؛ أُلغي المرتجع.");
      } else if (code === "invalid_note") {
        setError("الملاحظة يجب ألا تتجاوز 500 حرف.");
      } else if (code === "shop_cash_account_required" || code === "shop_cash_account_unavailable") {
        setError("اختر رقمًا فعالًا من أرقام المحل لرد المبلغ.");
      } else {
        toast.error("تعذر حفظ المرتجع");
      }
    } finally {
      setSaving(false);
    }
  };

  const submitLegacyLink = async () => {
    if (!linkingReturnId || !legacyReceiptId || processingReturnId) return;
    setProcessingReturnId(linkingReturnId);
    try {
      await linkLegacyReturn(linkingReturnId, legacyReceiptId);
      toast.success("تم ربط المرتجع بالفاتورة الأصلية");
      setLinkingReturnId("");
      setLegacyReceiptId("");
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "";
      toast.error(
        code === "legacy_return_amount_mismatch"
          ? "لا يتطابق مبلغ المرتجع مع الفاتورة بعد الخصم؛ لم يتغير السجل."
          : "تعذر ربط المرتجع. تحقق من الفاتورة والكمية.",
      );
    } finally {
      setProcessingReturnId("");
    }
  };

  const confirmExcludeLegacyReturn = async (record: SaleReturn) => {
    if (processingReturnId) return;
    setProcessingReturnId(record.id);
    try {
      await excludeLegacyReturnFromReports(record.id);
      toast.success("تم استبعاد المرتجع من المبيعات والأرباح، مع الإبقاء على حركة المخزون");
      setConfirmingExcludeReturnId("");
    } catch (reason) {
      console.error("legacy return exclusion failed:", reason);
      toast.error("تعذر استبعاد المرتجع من التقارير");
    } finally {
      setProcessingReturnId("");
    }
  };

  if (loading) {
    return <div className="space-y-4"><LoadingBlock label="جارٍ تحميل المرتجعات…" /><SkeletonList rows={5} /></div>;
  }
  if (!view) return null;

  return (
    <div className="space-y-5">
      <nav aria-label="المبيعات والمرتجعات" className="flex gap-2 border-b border-line">
        <Link to="/shop/sales" className="px-4 py-3 text-sm font-bold text-ink-2 hover:text-brand">المبيعات</Link>
        <Link to="/shop/returns" aria-current="page" className="border-b-2 border-brand px-4 py-3 text-sm font-extrabold text-brand">المرتجعات</Link>
      </nav>

      <section aria-labelledby="return-entry-heading" className="space-y-4 rounded-lg border border-line bg-card p-4 shadow-card">
        <div>
          <h2 id="return-entry-heading" className="text-lg font-extrabold">تسجيل مرتجع</h2>
          <p className="mt-1 text-sm text-ink-3">
            حدِّد الفاتورة بطريقتين: اكتب رقم الفاتورة، أو امسح باركود المنتج لتظهر لك الفواتير المسجَّل فيها المنتج وتختار منها. قيمة المرتجع بعد توزيع الخصم تُخصم من صافي المبيعات، ويُخصم هامش ربح الصنف المرتجع من الأرباح.
          </p>
        </div>
        {view.receipts.length === 0 ? (
          <EmptyState icon="receipt" title="لا توجد فواتير بيع" description="لا يمكن تسجيل مرتجع دون اختيار فاتورة بيع أصلية." />
        ) : sourceReceipt ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-page p-3">
            <div className="min-w-0">
              <p className="text-sm font-extrabold">الفاتورة المختارة: <span className="bidi">#{sourceReceipt.number}</span></p>
              <p className="mt-0.5 text-xs text-ink-3">
                {formatDateTime(sourceReceipt.createdAtIso)} · {sourceReceipt.lines.length} صنف · {formatEgp(sourceReceipt.totalPiastres)}
              </p>
            </div>
            <Button type="button" variant="secondary" className="h-9" onClick={clearReceiptSelection}>
              تغيير الفاتورة
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <p className="mb-2 text-sm font-bold text-ink-2">اختر طريقة تحديد الفاتورة</p>
              <div role="group" aria-label="طريقة تحديد الفاتورة" className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={lookupMode === "invoice"}
                  onClick={() => { setLookupMode("invoice"); setError(undefined); }}
                  className={chipCls(lookupMode === "invoice")}
                >
                  برقم الفاتورة
                </button>
                <button
                  type="button"
                  aria-pressed={lookupMode === "product"}
                  onClick={() => { setLookupMode("product"); setError(undefined); }}
                  className={chipCls(lookupMode === "product")}
                >
                  مسح المنتج
                </button>
              </div>
            </div>

            {lookupMode === "invoice" ? (
              <div className="space-y-3">
                <div>
                  <label htmlFor="return-invoice-number" className="mb-2 block text-sm font-bold text-ink-2">رقم الفاتورة</label>
                  <input
                    id="return-invoice-number"
                    type="text"
                    inputMode="numeric"
                    value={invoiceNumberQuery}
                    onChange={(event) => { setInvoiceNumberQuery(event.target.value); setError(undefined); }}
                    placeholder="مثال: 12"
                    className="h-11 w-full rounded-md border border-line bg-card px-3 text-base text-ink sm:max-w-xs"
                  />
                  {invoiceNumberQuery.trim() && !invoiceNumberMatch && parsedInvoiceNumber !== null && (
                    <p role="alert" className="mt-2 text-sm font-bold text-neg">لا توجد فاتورة بهذا الرقم</p>
                  )}
                  {parsedInvoiceNumber === null && invoiceNumberQuery.trim() && (
                    <p role="alert" className="mt-2 text-sm font-bold text-neg">أدخل رقم فاتورة صحيحًا</p>
                  )}
                </div>
                {invoiceNumberMatch && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-page p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold">فاتورة <span className="bidi">#{invoiceNumberMatch.number}</span></p>
                      <p className="mt-0.5 text-xs text-ink-3">
                        {formatDateTime(invoiceNumberMatch.createdAtIso)} · {invoiceNumberMatch.lines.length} صنف · {formatEgp(invoiceNumberMatch.totalPiastres)}
                      </p>
                    </div>
                    <Button type="button" onClick={() => selectReceipt(invoiceNumberMatch)}>
                      اختيار الفاتورة
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <BarcodeInput
                  id="return-product-scan"
                  value={productQuery}
                  onValueChange={(value) => { setProductQuery(value); setError(undefined); }}
                  onScan={(code) => {
                    const normalized = normalizeBarcode(code).toLocaleLowerCase();
                    const lower = code.toLocaleLowerCase();
                    const found = view.receipts.some((receipt) =>
                      receipt.lines.some((line) =>
                        normalizeBarcode(line.barcode).toLocaleLowerCase() === normalized ||
                        line.name.toLocaleLowerCase().includes(lower),
                      ),
                    );
                    if (!found) setError("لا توجد فاتورة مسجَّل فيها هذا المنتج");
                  }}
                  clearOnScan={false}
                  label="باركود المنتج"
                  placeholder="امسح باركود المنتج أو ابحث باسمه…"
                  hint="بعد المسح تظهر الفواتير التي سُجّل فيها المنتج لتختار منها"
                  error={error}
                />
                {productQuery.trim() && productInvoiceMatches.length === 0 && (
                  <p role="alert" className="rounded-md border border-warn-line bg-warn-bg p-3 text-sm text-warn">
                    لا توجد فواتير مسجَّل فيها هذا المنتج.
                  </p>
                )}
                {productInvoiceMatches.length > 0 && (
                  <ul className="divide-y divide-line overflow-hidden rounded-md border border-line" aria-label="الفواتير التي تحتوي على المنتج">
                    {productInvoiceMatches.map(({ receipt, line, remaining }) => (
                      <li key={receipt.id} className="flex flex-wrap items-center gap-3 p-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-extrabold">
                            فاتورة <span className="bidi">#{receipt.number}</span> · <span className="bidi">{formatDateTime(receipt.createdAtIso)}</span>
                          </p>
                          <p className="mt-0.5 truncate text-sm text-ink-2">
                            {line.name} × {line.qty} · <span className="bidi">{formatEgp(line.pricePiastres)}</span> للقطعة
                          </p>
                          <p className="mt-0.5 text-xs text-ink-3">
                            متبقي للإرجاع من هذه الفاتورة: <span className="bidi font-bold">{remaining}</span> · إجمالي الفاتورة <span className="bidi">{formatEgp(receipt.totalPiastres)}</span>
                          </p>
                        </div>
                        {remaining > 0 ? (
                          <Button type="button" onClick={() => selectReceipt(receipt, line)}>
                            اختيار الفاتورة
                          </Button>
                        ) : (
                          <span className="rounded-md border border-line bg-page px-3 py-2 text-xs font-bold text-ink-3">تم إرجاع كل الكمية</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
        {sourceReceipt && (
          <>
            <BarcodeInput
              id="return-product"
              value={query}
              onValueChange={(value) => { setQuery(value); setError(undefined); }}
              onScan={onScan}
              clearOnScan={false}
              inputRef={scanRef}
              autoFocus
              label="صنف من الفاتورة"
              placeholder="امسح باركود الصنف أو ابحث باسمه…"
              error={error}
            />
            {searchResults.length > 0 && (
              <ul className="divide-y divide-line overflow-hidden rounded-md border border-line" aria-label="أصناف الفاتورة القابلة للإرجاع">
                {searchResults.map((line) => (
                  <li key={line.productId}>
                    <button type="button" onClick={() => addLine(line)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-start hover:bg-page">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{line.name}</span>
                        <span dir="ltr" className="block text-start font-mono text-xs text-ink-3">{line.barcode}</span>
                      </span>
                      <span className="text-end text-xs text-ink-2">
                        <span className="block">متبقي من الفاتورة: {remainingFor(line.productId)}</span>
                        <span className="bidi">{formatEgp(line.pricePiastres)} للقطعة</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {sourceReceipt.lines.every((line) => remainingFor(line.productId) === 0) && (
              <p className="rounded-md border border-warn-line bg-warn-bg p-3 text-sm text-warn">
                لا توجد كميات متبقية للإرجاع من هذه الفاتورة.
              </p>
            )}
          </>
        )}

        {draft.length > 0 && (
          <div className="overflow-hidden rounded-md border border-line">
            <ul className="divide-y divide-line">
              {draft.map(({ line, qty }) => (
                <li key={line.productId} className="flex flex-wrap items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{line.name}</p>
                    <p className="bidi text-xs text-ink-3">{formatEgp(line.pricePiastres)} للقطعة · متاح إرجاع {remainingFor(line.productId)}</p>
                    {discountForDraftLine(line.productId, qty) > 0 && (
                      <p className="text-xs text-ink-3">
                        خصم الفاتورة الموزع على المرتجع: {formatEgp(discountForDraftLine(line.productId, qty))}
                      </p>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-sm font-bold">
                    الكمية
                    <input
                      type="number"
                      min={1}
                      max={remainingFor(line.productId)}
                      value={qty}
                      onChange={(event) => updateQty(line, event.target.value)}
                      className="h-10 w-20 rounded border border-line px-2 text-center"
                      aria-label={`كمية إرجاع ${line.name}`}
                    />
                  </label>
                  <span className="bidi font-extrabold">{formatEgp(returnLineTotal(line, qty))}</span>
                  <button type="button" onClick={() => setDraft((items) => items.filter((item) => item.line.productId !== line.productId))} className="text-sm font-bold text-neg">حذف</button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-page p-3">
              <span className="font-bold">طريقة رد المبلغ</span>
              <div role="group" aria-label="طريقة رد المبلغ" className="flex flex-wrap gap-2">
                {RETURN_METHODS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={method === option}
                    onClick={() => {
                      setMethod(option);
                      setCashAccountId(option === "cash" ? "" : cashAccounts.find(
                        (account) => account.provider === option && !account.archivedAtIso,
                      )?.id ?? "");
                    }}
                    className={chipCls(method === option)}
                  >{PAYMENT_LABEL[option]}</button>
                ))}
              </div>
              {method !== "cash" && (
                <div className="mt-3 min-w-56 flex-1">
                  <label htmlFor="return-cash-account" className="mb-1 block text-xs font-bold text-ink-2">رقم المحل الذي سيرد المبلغ</label>
                  <select id="return-cash-account" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} className="h-10 w-full rounded-md border border-line bg-card px-2 text-sm">
                    <option value="">اختر رقمًا</option>
                    {availableCashAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.phone}</option>)}
                  </select>
                </div>
              )}
              <span className="bidi text-lg font-extrabold text-neg">إجمالي المرتجع بعد الخصم: {formatEgp(total)}</span>
            </div>
          </div>
        )}
        {sourceReceipt && (
          <>
            <div>
              <label htmlFor="return-note" className="mb-2 block text-sm font-bold text-ink-2">ملاحظة (اختياري)</label>
              <textarea
                id="return-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={500}
                rows={3}
                className="w-full rounded-md border border-line bg-card px-3 py-2 text-base text-ink sm:max-w-xl"
                placeholder="أضف ملاحظة للمرتجع"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <Button type="button" onClick={submit} loading={saving} disabled={!draft.length}>
                <Icon name="receipt" size={16} />
                تأكيد المرتجع من فاتورة #{sourceReceipt.number}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={clearReceiptSelection}
              >
                إلغاء المرتجع
              </Button>
            </div>
          </>
        )}
        {!sourceReceipt && view.receipts.length > 0 && (
          <p role="status" className="rounded-md border border-warn-line bg-warn-bg p-3 text-sm text-warn">
            اختر فاتورة أصلية للمتابعة؛ إذا لم تكن موجودة، ألغِ العملية ولن يتم خصم شيء من المبيعات.
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="فترة المرتجعات" className="flex rounded-md border border-line bg-card p-1">
          {PERIODS.map((item) => (
            <button key={item.id} type="button" aria-pressed={period === item.id} onClick={() => setPeriod(item.id)} className={chipCls(period === item.id)}>{item.label}</button>
          ))}
        </div>
        {period === "custom" && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-card p-2 text-sm">
            <label htmlFor="returns-from" className="font-bold">من</label>
            <input id="returns-from" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="h-9 rounded border border-line px-2" dir="ltr" />
            <label htmlFor="returns-to" className="font-bold">إلى</label>
            <input id="returns-to" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="h-9 rounded border border-line px-2" dir="ltr" />
          </div>
        )}
        <div role="group" aria-label="طريقة رد المبلغ" className="flex rounded-md border border-line bg-card p-1">
          {METHODS.map((item) => (
            <button key={item.id} type="button" aria-pressed={methodFilter === item.id} onClick={() => setMethodFilter(item.id)} className={chipCls(methodFilter === item.id)}>{item.label}</button>
          ))}
        </div>
      </div>

      <section aria-labelledby="return-history-heading">
        <h2 id="return-history-heading" className="mb-3 text-lg font-extrabold">سجل المرتجعات <span className="text-sm font-bold text-ink-3">({visibleReturns.length})</span></h2>
        {visibleReturns.length === 0 ? (
          <EmptyState icon="receipt" title="لا توجد مرتجعات في هذه التصفية" description="سجّل مرتجعًا أو جرّب فترة أو طريقة رد أخرى." />
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {visibleReturns.map((record) => (
              <li key={record.id} className="p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">مرتجع <span className="bidi">#{record.number}</span></p>
                    <p className="text-xs text-ink-3">{formatDateTime(record.createdAtIso)}</p>
                    <p className="text-xs text-ink-3">
                      {record.voidedAtIso
                        ? "مستبعد من إجماليات المبيعات والأرباح — حركة المخزون محفوظة"
                        : record.receiptId
                        ? `فاتورة البيع الأصلية #${view.receipts.find((receipt) => receipt.id === record.receiptId)?.number ?? "—"}`
                        : "مرتجع قديم غير مرتبط بفاتورة"}
                    </p>
                  </div>
                  <PaymentBadge method={record.paymentMethod} />
                  {record.voidedAtIso ? (
                    <span className="bidi text-sm font-bold text-ink-3 line-through">
                      {formatEgp(record.totalPiastres)} · مستبعد
                    </span>
                  ) : (
                    <span className="bidi font-extrabold text-neg">−{formatEgp(record.totalPiastres)}</span>
                  )}
                </div>
                <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                  {record.lines.map((line) => (
                    <li key={line.productId} className="flex justify-between gap-3">
                      <span>
                        {line.name} × {line.qty}
                        {line.discountPiastres ? (
                          <span className="block text-xs text-ink-3">خصم موزع: {formatEgp(line.discountPiastres)}</span>
                        ) : null}
                      </span>
                      <span className="bidi text-ink-2">
                        {formatEgp(line.pricePiastres * line.qty - (line.discountPiastres ?? 0))}
                      </span>
                    </li>
                  ))}
                </ul>
                {record.note && <p className="mt-3 border-t border-line pt-3 text-sm text-ink-2">ملاحظة: {record.note}</p>}
                {!record.receiptId && !record.voidedAtIso && (
                  <div className="mt-3 border-t border-line pt-3">
                    {linkingReturnId === record.id ? (
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="min-w-56 flex-1 text-sm font-bold">
                          الفاتورة الأصلية
                          <select
                            value={legacyReceiptId}
                            onChange={(event) => setLegacyReceiptId(event.target.value)}
                            className="mt-1 h-10 w-full rounded-md border border-line bg-card px-3 font-normal"
                          >
                            <option value="">اختر فاتورة البيع</option>
                            {view.receipts.map((receipt) => (
                              <option key={receipt.id} value={receipt.id}>
                                #{receipt.number} · {formatDateTime(receipt.createdAtIso)} · {formatEgp(receipt.totalPiastres)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <Button
                          type="button"
                          onClick={submitLegacyLink}
                          loading={processingReturnId === record.id}
                          disabled={!legacyReceiptId}
                        >
                          ربط بالفاتورة
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setLinkingReturnId("");
                            setLegacyReceiptId("");
                          }}
                          disabled={processingReturnId === record.id}
                        >
                          إلغاء
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          className="h-9 px-3 text-xs"
                          onClick={() => {
                            setLinkingReturnId(record.id);
                            setLegacyReceiptId("");
                            setConfirmingExcludeReturnId("");
                          }}
                        >
                          ربط بالفاتورة الصحيحة
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          className="h-9 px-3 text-xs"
                          onClick={() => {
                            setConfirmingExcludeReturnId(record.id);
                            setLinkingReturnId("");
                          }}
                        >
                          استبعاد من الحسابات
                        </Button>
                      </div>
                    )}
                    {confirmingExcludeReturnId === record.id && (
                      <div className="mt-3 rounded-md border border-warn-line bg-warn-bg p-3">
                        <p className="text-sm font-bold text-warn">
                          سيُستبعد مبلغ المرتجع من صافي المبيعات والأرباح فقط. سيبقى السجل محفوظًا، ولن تتغير حركة القطع في المخزون.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="danger"
                            className="h-9 px-3 text-xs"
                            onClick={() => confirmExcludeLegacyReturn(record)}
                            loading={processingReturnId === record.id}
                          >
                            تأكيد الاستبعاد المالي
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            className="h-9 px-3 text-xs"
                            onClick={() => setConfirmingExcludeReturnId("")}
                            disabled={processingReturnId === record.id}
                          >
                            رجوع
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
