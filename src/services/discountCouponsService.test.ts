import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { createCouponBatch, findCouponByCode } from "./discountCouponsService";

beforeEach(async () => {
  await db.discountCoupons.clear();
});

describe("discount coupon batches", () => {
  it("creates unique barcodes and looks them up without regard to case or spaces", async () => {
    const coupons = await createCouponBatch({
      store: "mr_giny",
      count: 15,
      discountType: "percent",
      discountPercent: 10,
    });

    expect(coupons).toHaveLength(15);
    expect(new Set(coupons.map((coupon) => coupon.code)).size).toBe(15);
    expect(coupons[0]).toMatchObject({
      store: "mr_giny",
      status: "available",
      discountType: "percent",
      discountPercent: 10,
    });
    await expect(findCouponByCode(` ${coupons[0]!.code.toLowerCase()} `)).resolves.toMatchObject({
      id: coupons[0]!.id,
    });
  });

  it("rejects invalid counts and discounts", async () => {
    await expect(createCouponBatch({
      store: "alban_sharaf",
      count: 0,
      discountType: "fixed",
      discountPiastres: 100,
    })).rejects.toThrow("invalid_coupon_count");

    await expect(createCouponBatch({
      store: "alban_sharaf",
      count: 1,
      discountType: "percent",
      discountPercent: 101,
    })).rejects.toThrow("invalid_coupon_discount");
  });
});
