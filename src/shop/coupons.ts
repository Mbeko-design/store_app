import type { DiscountCoupon } from "./types";

export const COUPON_CODE_PREFIX = "CPN-";
export const COUPON_CODE_PATTERN = /^CPN-[A-F0-9]{16}$/;
export const COUPONS_PER_A4_PAGE = 12;

export function normalizeCouponCode(code: string): string {
  return code.trim().replace(/\s+/g, "").toUpperCase();
}

export function couponDiscountPiastres(coupon: DiscountCoupon, subtotalPiastres: number): number {
  if (!Number.isSafeInteger(subtotalPiastres) || subtotalPiastres < 0) {
    throw new Error("invalid_subtotal");
  }
  if (coupon.discountType === "fixed") {
    if (!Number.isSafeInteger(coupon.discountPiastres) || coupon.discountPiastres <= 0) {
      throw new Error("invalid_coupon_discount");
    }
    if (coupon.discountPiastres > subtotalPiastres) throw new Error("coupon_discount_exceeds_subtotal");
    return coupon.discountPiastres;
  }
  if (!Number.isFinite(coupon.discountPercent) || coupon.discountPercent <= 0 || coupon.discountPercent > 100) {
    throw new Error("invalid_coupon_discount");
  }
  return Math.round((subtotalPiastres * coupon.discountPercent) / 100);
}

export function couponPageCount(count: number): number {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("invalid_coupon_count");
  return Math.ceil(count / COUPONS_PER_A4_PAGE);
}
