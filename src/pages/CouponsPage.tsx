import { useMemo, useState } from "react";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Field, inputCls } from "../components/Field";
import { Icon } from "../components/Icon";
import { LoadingBlock, SkeletonList } from "../components/Skeleton";
import { useToast } from "../components/Toast";
import { useDiscountCoupons } from "../hooks/useShop";
import { useLoading } from "../hooks/useData";
import {
  COUPON_STORE_LABEL,
  COUPONS_PER_A4_PAGE,
  couponPageCount,
  type CouponStore,
  type DiscountCoupon,
} from "../shop";
import { formatDateTime, formatEgp } from "../utils/format";
import { parseAmountInput } from "../validation/money";
import { parseCouponPercentInput } from "../validation/coupons";
import {
  createCouponBatch,
  type CreateCouponBatchInput,
} from "../services/discountCouponsService";
import { printCoupons, reserveCouponsPrintWindow } from "../utils/printCoupons";

type DiscountType = "fixed" | "percent";
type CouponBatch = {
  id: string;
  coupons: DiscountCoupon[];
  createdAtIso: string;
};

function offerLabel(coupon: DiscountCoupon): string {
  return coupon.discountType === "fixed"
    ? `خصم ${formatEgp(coupon.discountPiastres)}`
    : `خصم ${coupon.discountPercent}%`;
}

export function CouponsPage() {
  const coupons = useDiscountCoupons();
  const loading = useLoading(coupons);
  const toast = useToast();
  const [store, setStore] = useState<CouponStore>("alban_sharaf");
  const [discountType, setDiscountType] = useState<DiscountType>("fixed");
  const [discountValue, setDiscountValue] = useState("");
  const [countValue, setCountValue] = useState("10");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const batches = useMemo(() => {
    const groups = new Map<string, DiscountCoupon[]>();
    for (const coupon of coupons ?? []) {
      const current = groups.get(coupon.batchId) ?? [];
      current.push(coupon);
      groups.set(coupon.batchId, current);
    }
    return [...groups.entries()]
      .map(([id, batchCoupons]): CouponBatch => ({
        id,
        coupons: batchCoupons,
        createdAtIso: batchCoupons[0]?.createdAtIso ?? "",
      }))
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  }, [coupons]);

  const availableCount = coupons?.filter((coupon) => coupon.status === "available").length ?? 0;
  const redeemedCount = coupons?.filter((coupon) => coupon.status === "redeemed").length ?? 0;

  const prepareBatch = (): CreateCouponBatchInput | undefined => {
    const normalizedCount = countValue.trim()
      .replace(/[٠١٢٣٤٥٦٧٨٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
      .replace(/[۰۱۲۳۴۵۶۷۸۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
    if (!/^\d+$/.test(normalizedCount)) {
      setError("أدخل عددًا صحيحًا للكوبونات");
      return undefined;
    }
    const count = Number(normalizedCount);
    if (!Number.isSafeInteger(count) || count < 1 || count > 1000) {
      setError("عدد الكوبونات يجب أن يكون من 1 إلى 1000");
      return undefined;
    }

    if (discountType === "fixed") {
      const parsed = parseAmountInput(discountValue);
      if (!parsed.ok || parsed.piastres <= 0) {
        setError(parsed.ok ? "أدخل خصمًا أكبر من صفر" : parsed.error);
        return undefined;
      }
      return { store, count, discountType, discountPiastres: parsed.piastres };
    }

    const parsed = parseCouponPercentInput(discountValue);
    if (!parsed.ok) {
      setError(parsed.error);
      return undefined;
    }
    return { store, count, discountType, discountPercent: parsed.percent };
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const input = prepareBatch();
    if (!input) return;

    const printWindow = reserveCouponsPrintWindow();
    if (!printWindow) {
      setError("اسمح بالنوافذ المنبثقة لفتح صفحة الطباعة");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const batch = await createCouponBatch(input);
      setDiscountValue("");
      try {
        await printCoupons(printWindow, batch);
        toast.success(`تم إنشاء ${batch.length} كوبون وفتح ورقة الطباعة`);
      } catch (printError) {
        console.error("coupon batch printing failed:", printError);
        printWindow.close();
        toast.error("تم إنشاء الكوبونات لكن تعذرت طباعتها؛ يمكنك إعادة طباعتها من سجل الدفعات");
      }
    } catch (saveError) {
      console.error("coupon batch creation failed:", saveError);
      printWindow.close();
      toast.error("تعذر إنشاء الكوبونات. راجع البيانات وحاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  const reprintBatch = async (batch: CouponBatch) => {
    const printWindow = reserveCouponsPrintWindow();
    if (!printWindow) {
      toast.error("اسمح بالنوافذ المنبثقة لإعادة طباعة الكوبونات");
      return;
    }
    try {
      await printCoupons(printWindow, batch.coupons);
    } catch (printError) {
      console.error("coupon batch reprint failed:", printError);
      printWindow.close();
      toast.error("تعذرت إعادة طباعة هذه الدفعة");
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <LoadingBlock label="جارٍ تحميل الكوبونات…" />
        <SkeletonList rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-line bg-card p-4 shadow-card">
        <h2 className="text-lg font-extrabold">إنشاء كوبونات خصم</h2>
        <p className="mt-1 text-sm text-ink-3">
          أنشئ باركودًا فريدًا لكل كوبون. عند مسحه في نقطة البيع يُطبّق الخصم ويُستهلك الكوبون بعد حفظ الفاتورة.
        </p>
        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="المحل" htmlFor="coupon-store">
              <select id="coupon-store" value={store} onChange={(event) => {
                if (event.target.value === "alban_sharaf" || event.target.value === "mr_giny") {
                  setStore(event.target.value);
                }
              }} className={inputCls}>
                <option value="alban_sharaf">البان شرف</option>
                <option value="mr_giny">مستر جنيه</option>
              </select>
            </Field>
            <Field label="نوع الخصم" htmlFor="coupon-discount-type">
              <select id="coupon-discount-type" value={discountType} onChange={(event) => {
                if (event.target.value === "fixed" || event.target.value === "percent") {
                  setDiscountType(event.target.value);
                  setDiscountValue("");
                }
              }} className={inputCls}>
                <option value="fixed">مبلغ بالجنيه</option>
                <option value="percent">نسبة مئوية</option>
              </select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={discountType === "fixed" ? "قيمة الخصم بالجنيه" : "نسبة الخصم"}
              htmlFor="coupon-discount-value"
              required
              hint={discountType === "fixed" ? "مثال: 25" : "أدخل نسبة من 0 إلى 100، مثل 10"}
            >
              <input
                id="coupon-discount-value"
                type="text"
                inputMode="decimal"
                value={discountValue}
                onChange={(event) => { setDiscountValue(event.target.value); setError(""); }}
                className={inputCls}
              />
            </Field>
            <Field label="عدد الكوبونات" htmlFor="coupon-count" required hint="حد أقصى 1000 كوبون في الدفعة">
              <input
                id="coupon-count"
                type="text"
                inputMode="numeric"
                value={countValue}
                onChange={(event) => { setCountValue(event.target.value); setError(""); }}
                className={inputCls}
              />
            </Field>
          </div>

          {error && <p role="alert" className="rounded-md border border-neg-line bg-neg-bg p-3 text-sm font-bold text-neg">{error}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" loading={saving}>
              <Icon name="barcode" size={16} />
              إنشاء وطباعة على A4
            </Button>
            <span className="text-xs text-ink-3">{COUPONS_PER_A4_PAGE} كوبونًا في الصفحة، بإطارات سوداء للقص.</span>
          </div>
        </form>
      </section>

      <section aria-label="حالة الكوبونات" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-line bg-card p-4">
          <p className="text-sm font-bold text-ink-2">متاحة للاستخدام</p>
          <p className="mt-1 bidi text-2xl font-extrabold text-pos">{availableCount}</p>
        </div>
        <div className="rounded-lg border border-line bg-card p-4">
          <p className="text-sm font-bold text-ink-2">مستخدمة</p>
          <p className="mt-1 bidi text-2xl font-extrabold text-ink-3">{redeemedCount}</p>
        </div>
      </section>

      <section aria-labelledby="coupon-batches-heading" className="space-y-3">
        <h2 id="coupon-batches-heading" className="text-lg font-extrabold">دفعات الكوبونات</h2>
        {batches.length === 0 ? (
          <EmptyState icon="barcode" title="لا توجد كوبونات بعد" description="أنشئ دفعة جديدة لتوليد أكواد فريدة وطباعتها." />
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {batches.map((batch) => {
              const first = batch.coupons[0];
              if (!first) return null;
              const redeemed = batch.coupons.filter((coupon) => coupon.status === "redeemed").length;
              return (
                <li key={batch.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{COUPON_STORE_LABEL[first.store]} · {offerLabel(first)}</p>
                    <p className="text-xs text-ink-3">
                      {formatDateTime(batch.createdAtIso)} · {batch.coupons.length} كوبون · {redeemed} مستخدم · {couponPageCount(batch.coupons.length)} صفحة A4
                    </p>
                  </div>
                  <Button type="button" variant="secondary" className="h-9" onClick={() => void reprintBatch(batch)}>
                    <Icon name="barcode" size={15} />
                    إعادة الطباعة
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
