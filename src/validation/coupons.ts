export type CouponPercentResult =
  | { ok: true; percent: number }
  | { ok: false; error: string };

export function parseCouponPercentInput(raw: string): CouponPercentResult {
  const normalized = raw.trim()
    .replace(/[٠١٢٣٤٥٦٧٨٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰۱۲۳۴۵۶۷۸۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٪%]/g, "")
    .replace(/[٫,]/g, ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    return { ok: false, error: "أدخل نسبة صحيحة بين 0 و100" };
  }
  const percent = Number(normalized);
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
    return { ok: false, error: "النسبة يجب أن تكون أكبر من صفر ولا تتجاوز 100%" };
  }
  return { ok: true, percent };
}
