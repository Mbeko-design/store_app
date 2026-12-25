import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  addToCart,
  cartCount,
  cartTotal,
  couponDiscountPiastres,
  COUPON_CODE_PREFIX,
  COUPON_STORE_LABEL,
  normalizeCouponCode,
  removeLine,
  setLineQty,
  totalAfterDiscount,
  type CartLine,
  type DiscountCoupon,
  type PaymentMethod,
  type Product,
  type Receipt,
} from "../shop";
import { PAYMENT_LABEL } from "../shop/types";
import { findByBarcode } from "../services/productsService";
import { findCouponByCode } from "../services/discountCouponsService";
import { isValidBarcode } from "../validation/shop";
import { saveReceipt } from "../services/receiptsService";
import { useShopCashAccounts, useShopView } from "../hooks/useShop";
import { BarcodeInput } from "../components/BarcodeInput";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icon";
import { ProductFormDialog } from "../components/ProductFormDialog";
import { PaymentBadge } from "../components/ShopBadges";
import { ReceiptPrintButton } from "../components/ReceiptPrintButton";
import { Field, inputCls } from "../components/Field";
import { useToast } from "../components/Toast";
import { formatEgp, formatTime } from "../utils/format";
import { parseAmountInput } from "../validation/money";

const METHODS: PaymentMethod[] = ["cash", "vodafone", "instapay"];

/**
 * نقطة البيع — scan → cart → save.
 * USB scanner types the barcode + Enter; re-scanning increments qty.
 * Saving writes the receipt + stock moves atomically (service re-checks stock).
 */
export function PosPage() {
  const view = useShopView();
  const cashAccounts = useShopCashAccounts() ?? [];
  const toast = useToast();
  const scanRef = useRef<HTMLInputElement>(null);

  const [scanValue, setScanValue] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [cashAccountId, setCashAccountId] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountError, setDiscountError] = useState<string | undefined>();
  const [receiptNote, setReceiptNote] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<DiscountCoupon | null>(null);
  const [couponError, setCouponError] = useState<string | undefined>();
  const [scanError, setScanError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Receipt | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);

  const stockOf = useMemo(() => {
    const map = new Map(view?.rows.map((r) => [r.product.id, r.stock]) ?? []);
    return (id: string) => map.get(id) ?? 0;
  }, [view]);

  const searchResults = useMemo(() => {
    const query = scanValue.trim().toLocaleLowerCase();
    if (!query || !view) return [];
    return view.rows
      .filter(({ product }) =>
        product.name.toLocaleLowerCase().includes(query) || product.barcode.toLocaleLowerCase().startsWith(query),
      )
      .slice(0, 8);
  }, [scanValue, view]);

  const focusScan = () => requestAnimationFrame(() => scanRef.current?.focus());
  const subtotalPiastres = cartTotal(cart);
  const requiredProvider = method === "cash" ? undefined : method;
  const availableCashAccounts = cashAccounts.filter(
    (account) => !account.archivedAtIso && account.provider === requiredProvider,
  );
  const choosePaymentMethod = (nextMethod: PaymentMethod) => {
    setMethod(nextMethod);
    if (nextMethod === "cash") {
      setCashAccountId("");
    } else {
      const available = cashAccounts.filter((account) => !account.archivedAtIso && account.provider === nextMethod);
      setCashAccountId((current) => available.some((account) => account.id === current) ? current : available[0]?.id ?? "");
    }
  };
  const parsedDiscount = discountAmount.trim() ? parseAmountInput(discountAmount) : undefined;
  const discountPiastres = parsedDiscount?.ok ? parsedDiscount.piastres : 0;
  let couponDiscount = 0;
  let couponIssue: string | undefined;
  if (appliedCoupon && cart.length > 0) {
    try {
      couponDiscount = couponDiscountPiastres(appliedCoupon, subtotalPiastres);
    } catch (err) {
      couponIssue = err instanceof Error && err.message === "coupon_discount_exceeds_subtotal"
        ? "إجمالي الفاتورة أقل من قيمة هذا الكوبون"
        : "تعذر احتساب خصم الكوبون";
    }
  }
  const activeDiscountPiastres = appliedCoupon ? couponDiscount : discountPiastres;
  const discountTooLarge = appliedCoupon ? Boolean(couponIssue) : discountPiastres > subtotalPiastres;
  const finalTotalPiastres = discountTooLarge ? subtotalPiastres : totalAfterDiscount(subtotalPiastres, activeDiscountPiastres);
  const discountInputError =
    appliedCoupon
      ? couponError ?? couponIssue
      : discountError ??
        (discountAmount.trim() && parsedDiscount && !parsedDiscount.ok
          ? parsedDiscount.error
          : discountTooLarge
            ? "قيمة الخصم لا يمكن أن تكون أكبر من إجمالي الفاتورة"
            : undefined);

  const addProduct = (product: Product) => {
    setScanValue("");
    setUnknownBarcode(null);
    if (product.archivedAtIso) {
      setScanError(`الصنف «${product.name}» مؤرشف — أعده من قائمة المنتجات قبل البيع`);
      return;
    }
    // Any new scan dismisses the "saved receipt" panel → fresh receipt.
    const baseCart = saved ? [] : cart;
    if (saved) {
      setSaved(null);
      setDiscountAmount("");
      setDiscountError(undefined);
      setReceiptNote("");
      setAppliedCoupon(null);
      setCouponError(undefined);
    }

    const res = addToCart(baseCart, product, stockOf(product.id));
    if (res.error === "out_of_stock") {
      setScanError(`الكمية غير متاحة — «${product.name}» المتبقي: ${stockOf(product.id)}`);
      return;
    }
    setCart(res.cart);
    setScanError(undefined);
  };

  const onScan = async (query: string) => {
    if (!view) return;
    setScanError(undefined);
    const normalizedQuery = normalizeCouponCode(query);
    if (normalizedQuery.startsWith(COUPON_CODE_PREFIX)) {
      let coupon;
      try {
        coupon = await findCouponByCode(normalizedQuery);
      } catch (err) {
        console.error("coupon lookup failed:", err);
        setScanError("تعذر التحقق من الكوبون — حاول مرة أخرى");
        return;
      }
      if (!coupon) {
        const product = await findByBarcode(query).catch(() => undefined);
        if (product) {
          addProduct(product);
          return;
        }
        setScanError("هذا الكوبون غير مسجل في النظام");
        return;
      }
      if (coupon.status !== "available") {
        setScanError("هذا الكوبون مستخدم بالفعل");
        return;
      }
      if (appliedCoupon) {
        setScanError("يسمح بكوبون واحد فقط لكل فاتورة");
        return;
      }
      setAppliedCoupon(coupon);
      setCouponError(undefined);
      setDiscountAmount("");
      setDiscountError(undefined);
      setScanValue("");
      if (saved) {
        setSaved(null);
        setCart([]);
      }
      return;
    }
    const product = await findByBarcode(query).catch(() => undefined);
    if (product) {
      addProduct(product);
      return;
    }

    const lowerQuery = query.trim().toLocaleLowerCase();
    const hasSuggestions = view.rows.some(
      ({ product: item }) =>
        item.name.toLocaleLowerCase().includes(lowerQuery) ||
        item.barcode.toLocaleLowerCase().startsWith(lowerQuery),
    );
    if (hasSuggestions) return;

    if (isValidBarcode(query)) {
      setScanValue("");
      setUnknownBarcode(query);
      return;
    }
    setScanError("لا يوجد منتج بهذا الاسم أو بداية الباركود");
  };

  const submit = async () => {
    if (saving || cart.length === 0) return; // double-submit guard
    if (method !== "cash" && !availableCashAccounts.some((account) => account.id === cashAccountId)) {
      setScanError("اختر رقم المحل المستلم قبل حفظ الفاتورة");
      return;
    }
    if (appliedCoupon && couponError) return;
    if (appliedCoupon && couponIssue) {
      setCouponError(couponIssue);
      return;
    }
    if (!appliedCoupon && discountAmount.trim() && (!parsedDiscount?.ok || parsedDiscount.piastres > subtotalPiastres)) {
      setDiscountError(
        parsedDiscount && !parsedDiscount.ok
          ? parsedDiscount.error
          : "قيمة الخصم لا يمكن أن تكون أكبر من إجمالي الفاتورة",
      );
      return;
    }
    setDiscountError(undefined);
    setSaving(true);
    try {
      const receipt = await saveReceipt({
        lines: cart,
        paymentMethod: method,
        ...(method !== "cash" ? { cashAccountId } : {}),
        note: receiptNote,
        ...(appliedCoupon ? { couponId: appliedCoupon.id } : discountPiastres > 0 ? { discountPiastres } : {}),
      });
      setSaved(receipt);
      setCart([]);
      setDiscountAmount("");
      setReceiptNote("");
      setAppliedCoupon(null);
      setCouponError(undefined);
      setScanError(undefined);
      toast.success(`تم حفظ الفاتورة رقم ${receipt.number}`);
      focusScan();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "invalid_discount") {
        setDiscountError("قيمة الخصم غير صحيحة أو أكبر من إجمالي الفاتورة");
      } else if (code === "coupon_not_available") {
        setCouponError("هذا الكوبون لم يعد متاحًا؛ أزله أو استخدم كوبونًا آخر");
      } else if (code === "coupon_discount_exceeds_subtotal") {
        setCouponError("إجمالي الفاتورة أقل من قيمة هذا الكوبون");
      } else if (code === "shop_cash_account_required" || code === "shop_cash_account_unavailable") {
        setScanError("اختر رقمًا فعالًا من أرقام المحل لاستقبال الدفع");
      } else if (code === "insufficient_stock" || code === "product_missing" || code === "product_archived") {
        toast.error(
          code === "product_archived"
            ? "تمت أرشفة أحد الأصناف — أعده من قائمة المنتجات قبل البيع"
            : "الكمية المتاحة تغيّرت — راجع الأسطر وحاول مجددًا",
        );
        setCart([]); // stale cart — start clean (live data has refreshed)
      } else {
        toast.error("تعذر حفظ الفاتورة");
      }
    } finally {
      setSaving(false);
    }
  };

  const clearCart = () => {
    setCart([]);
    setDiscountAmount("");
    setDiscountError(undefined);
    setReceiptNote("");
    setAppliedCoupon(null);
    setCouponError(undefined);
    setScanError(undefined);
    focusScan();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Scan field */}
      <section aria-label="مسح الباركود" className="rounded-lg border border-line bg-card p-4 shadow-card">
        <BarcodeInput
          id="pos-scan"
          value={scanValue}
          onValueChange={(v) => {
            setScanValue(v);
            setScanError(undefined);
            if (saved) setSaved(null); // typing starts a new receipt
          }}
          onScan={onScan}
          clearOnScan={false}
          inputRef={scanRef}
          big
          autoFocus
          label=""
          placeholder="امسح الباركود أو ابحث بالاسم/أول أرقام الباركود…"
        />
        <p className="mt-2 text-xs text-ink-3">
          امسح باركود المنتج لإضافته أو امسح كوبون الخصم لتطبيقه، ويمكنك البحث بالاسم أو بداية باركود المنتج.
        </p>

        {searchResults.length > 0 && (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-md border border-line bg-card" aria-label="نتائج البحث عن المنتجات">
            {searchResults.map(({ product, stock }) => (
              <li key={product.id}>
                <button
                  type="button"
                  disabled={stock <= 0}
                  onClick={() => addProduct(product)}
                  className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-start hover:bg-page disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{product.name}</span>
                    <span dir="ltr" className="block text-start font-mono text-xs text-ink-3">{product.barcode}</span>
                  </span>
                  <span className="bidi shrink-0 text-xs text-ink-2">
                    {stock > 0 ? `${stock} متاح · ${formatEgp(product.pricePiastres)}` : "نفد المخزون"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {scanError && (
          <div
            className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-neg-line bg-neg-bg p-3 text-sm font-bold text-neg"
            role="alert"
          >
            <Icon name="alert" size={16} className="shrink-0" />
            <span className="min-w-0 flex-1">{scanError}</span>
          </div>
        )}

        {/* Unknown barcode → registration dialog opens immediately (prefilled). */}
        {unknownBarcode && (
          <ProductFormDialog
            open={true}
            barcodePreset={unknownBarcode}
            onClose={() => {
              // Keep «باركود غير مسجل» visible after dismissing the dialog.
              setUnknownBarcode(null);
              focusScan();
            }}
            onSaved={(p) => {
              setUnknownBarcode(null);
              setScanError(undefined);
              toast.success(`تم تسجيل «${p.name}» — امسحه الآن لإضافته`);
              focusScan();
            }}
          />
        )}
      </section>

      {/* Saved receipt panel */}
      {saved && (
        <section aria-label="تم حفظ الفاتورة" className="rounded-lg border border-pos-line bg-pos-bg p-4">
          <p className="flex items-center gap-2 font-extrabold text-pos">
            <Icon name="checkCircle" size={20} />
            تم حفظ الفاتورة رقم <span className="bidi">#{saved.number}</span>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-2">
            <span className="bidi font-extrabold text-pos">{formatEgp(saved.totalPiastres)}</span>
            <span>
              <span className="bidi">{saved.lines.reduce((s, l) => s + l.qty, 0)}</span> قطعة
            </span>
            <PaymentBadge method={saved.paymentMethod} />
            <span className="bidi font-mono text-xs">{formatTime(saved.createdAtIso)}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <ReceiptPrintButton receipt={saved} />
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setSaved(null);
                setDiscountAmount("");
              }}
            >
              فاتورة جديدة
            </Button>
          </div>
        </section>
      )}

      {/* Cart */}
      <section aria-label="أسطر الفاتورة" className="rounded-lg border border-line bg-card shadow-card">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="font-extrabold">
            الفاتورة الحالية <span className="text-sm font-bold text-ink-3">({cartCount(cart)} قطعة)</span>
          </h2>
          {cart.length > 0 && (
            <button type="button" onClick={clearCart} className="text-sm font-bold text-neg underline underline-offset-4">
              إفراغ الفاتورة
            </button>
          )}
        </div>

        {cart.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon="barcode"
              title="امسح أول منتج"
              description="وجّه الماسح نحو باركود المنتج ليُضاف إلى الفاتورة تلقائيًا."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {cart.map((line) => {
              const onHand = stockOf(line.productId);
              const atMax = line.qty >= onHand;
              return (
                <li key={line.productId} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-40 flex-1">
                    <p className="font-bold">{line.name}</p>
                    <p dir="ltr" className="mt-0.5 text-start font-mono text-xs text-ink-3">
                      {line.barcode} · {formatEgp(line.pricePiastres)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1" aria-label={`كمية ${line.name}`}>
                    <button
                      type="button"
                      className="grid size-9 place-items-center rounded-md border border-line text-ink-2 hover:bg-page disabled:opacity-40"
                      onClick={() => setCart((c) => setLineQty(c, line.productId, line.qty - 1, onHand))}
                      aria-label="إنقاص الكمية"
                    >
                      <Icon name="arrowDown" size={14} />
                    </button>
                    <span className="bidi w-10 text-center font-extrabold">{line.qty}</span>
                    <button
                      type="button"
                      disabled={atMax}
                      title={atMax ? `المتبقي فقط ${onHand}` : "زيادة الكمية"}
                      className="grid size-9 place-items-center rounded-md border border-line text-ink-2 hover:bg-page disabled:opacity-40"
                      onClick={() => setCart((c) => setLineQty(c, line.productId, line.qty + 1, onHand))}
                      aria-label="زيادة الكمية"
                    >
                      <Icon name="plus" size={14} />
                    </button>
                  </div>

                  <span className="bidi w-24 text-end font-extrabold">{formatEgp(line.pricePiastres * line.qty)}</span>

                  <button
                    type="button"
                    className="grid size-9 place-items-center rounded-md text-neg hover:bg-neg-bg"
                    onClick={() => setCart((c) => removeLine(c, line.productId))}
                    aria-label={`إزالة ${line.name}`}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Payment + save */}
      <section aria-label="الدفع والحفظ" className="rounded-lg border border-line bg-card p-4 shadow-card">
        {appliedCoupon ? (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-pos-line bg-pos-bg p-3">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-pos">
                {COUPON_STORE_LABEL[appliedCoupon.store]} ·{" "}
                {appliedCoupon.discountType === "fixed"
                  ? `خصم ${formatEgp(appliedCoupon.discountPiastres)}`
                  : `خصم ${appliedCoupon.discountPercent}%`}
              </p>
              <p dir="ltr" className="mt-1 text-start font-mono text-xs text-ink-3">{appliedCoupon.code}</p>
              {discountInputError && <p role="alert" className="mt-2 text-sm font-bold text-neg">{discountInputError}</p>}
            </div>
            <Button
              type="button"
              variant="secondary"
              className="h-9"
              onClick={() => {
                setAppliedCoupon(null);
                setCouponError(undefined);
              }}
            >
              إزالة الكوبون
            </Button>
          </div>
        ) : (
          <div className="mb-4 max-w-sm">
            <Field label="قيمة الخصم بالجنيه (اختياري)" htmlFor="discount-amount" error={discountInputError} hint="اتركها فارغة بدون خصم">
              <input
                id="discount-amount"
                type="text"
                inputMode="decimal"
                value={discountAmount}
                onChange={(event) => {
                  setDiscountAmount(event.target.value);
                  setDiscountError(undefined);
                }}
                placeholder="مثال: 25"
                className={inputCls}
              />
            </Field>
          </div>
        )}

        <div>
          <span className="mb-2 block text-sm font-bold text-ink-2" id="pay-method-label">
            طريقة الدفع
          </span>
          <div role="radiogroup" aria-labelledby="pay-method-label" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {METHODS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => choosePaymentMethod(m)}
                className={`flex h-12 items-center justify-center gap-2 rounded-md border-2 text-sm font-bold transition-colors ${
                  method === m
                    ? m === "cash"
                      ? "border-cash bg-cash-bg text-cash"
                      : "border-brand bg-brand/8 text-brand"
                    : "border-line bg-card text-ink-2 hover:bg-page"
                }`}
              >
                <Icon name={m === "cash" ? "wallet" : "phone"} size={18} />
                {PAYMENT_LABEL[m]}
              </button>
            ))}
          </div>
          {method !== "cash" && (
            <div className="mt-3 max-w-xl">
              {availableCashAccounts.length > 0 ? (
                <Field label="رقم المحل المستلم" htmlFor="pos-cash-account" required>
                  <select id="pos-cash-account" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} className={inputCls}>
                    {availableCashAccounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name} · {account.phone}</option>
                    ))}
                  </select>
                </Field>
              ) : (
                <p className="rounded-md border border-warn-line bg-warn-bg p-3 text-sm text-warn">
                  أضف رقمًا من نوع {PAYMENT_LABEL[method]} أولًا من{" "}
                  <Link to="/shop/cash?tab=accounts" className="font-bold underline">أرقام المحل في درج الكاش والرصيد</Link>.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-4">
          <label htmlFor="receipt-note" className="mb-2 block text-sm font-bold text-ink-2">ملاحظة الفاتورة (اختياري)</label>
          <textarea
            id="receipt-note"
            value={receiptNote}
            onChange={(event) => setReceiptNote(event.target.value)}
            maxLength={500}
            rows={3}
            className="w-full rounded-md border border-line bg-card px-3 py-2 text-base text-ink"
            placeholder="أضف ملاحظة تظهر مع الفاتورة"
          />
        </div>

        <div className="mt-4 space-y-2 border-t border-line pt-4">
          {activeDiscountPiastres > 0 && (
            <>
              <div className="flex items-center justify-between gap-3 text-sm text-ink-2">
                <span>قبل الخصم</span>
                <span className="bidi">{formatEgp(subtotalPiastres)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm font-bold text-pos">
                <span>
                  {appliedCoupon ? "خصم الكوبون" : "الخصم"}
                </span>
                <span className="bidi">−{formatEgp(activeDiscountPiastres)}</span>
              </div>
            </>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-ink-2">الإجمالي المستحق</span>
            <span className="bidi text-2xl font-extrabold text-brand">{formatEgp(finalTotalPiastres)}</span>
          </div>
        </div>

        <Button type="button" variant="primary" className="mt-4 w-full" loading={saving} disabled={cart.length === 0} onClick={submit}>
          <Icon name="receipt" size={16} />
          حفظ الفاتورة
        </Button>
        <p className="mt-2 text-center text-[11px] text-ink-3">
          فواتير المتجر لا تُحتسب في حسابات فيودافون كاش — قسم مستقل.
        </p>
      </section>
    </div>
  );
}
