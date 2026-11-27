import { describe, expect, it } from "vitest";
import { couponDiscountPiastres, couponPageCount } from "./coupons";
import type { DiscountCoupon } from "./types";

const fixedCoupon: DiscountCoupon = {
  id: "coupon-1",
  batchId: "batch-1",
  code: "CPN-ONE",
  store: "alban_sharaf",
  status: "available",
  discountType: "fixed",
  discountPiastres: 2500,
  createdAtIso: "2026-11-10T00:00:00.000Z",
};

describe("coupon discount math", () => {
  it("uses fixed discounts and rejects an amount greater than the subtotal", () => {
    expect(couponDiscountPiastres(fixedCoupon, 10_000)).toBe(2500);
    expect(() => couponDiscountPiastres(fixedCoupon, 2000)).toThrow("coupon_discount_exceeds_subtotal");
  });

  it("rounds percentage discounts to whole piastres", () => {
    const percentCoupon: DiscountCoupon = {
      id: fixedCoupon.id,
      batchId: fixedCoupon.batchId,
      code: fixedCoupon.code,
      store: fixedCoupon.store,
      status: fixedCoupon.status,
      createdAtIso: fixedCoupon.createdAtIso,
      discountType: "percent",
      discountPercent: 12.5,
    };
    expect(couponDiscountPiastres(percentCoupon, 10_001)).toBe(1250);
  });

  it("counts A4 pages in groups of twelve", () => {
    expect(couponPageCount(0)).toBe(0);
    expect(couponPageCount(12)).toBe(1);
    expect(couponPageCount(13)).toBe(2);
  });
});
