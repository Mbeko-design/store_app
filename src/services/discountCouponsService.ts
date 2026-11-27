import { normalizeCouponCode, COUPON_CODE_PREFIX } from "../shop/coupons";
import type { CouponStore, DiscountCoupon } from "../shop/types";
import { newId } from "../utils/labels";
import { db } from "./db";

const MAX_COUPON_BATCH = 1000;

export type CreateCouponBatchInput = {
  store: CouponStore;
  count: number;
} & (
  | { discountType: "fixed"; discountPiastres: number }
  | { discountType: "percent"; discountPercent: number }
);

export async function createCouponBatch(input: CreateCouponBatchInput): Promise<DiscountCoupon[]> {
  if (!["alban_sharaf", "mr_giny"].includes(input.store)) throw new Error("invalid_coupon_store");
  if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > MAX_COUPON_BATCH) {
    throw new Error("invalid_coupon_count");
  }
  if (input.discountType === "fixed") {
    if (!Number.isSafeInteger(input.discountPiastres) || input.discountPiastres < 1) {
      throw new Error("invalid_coupon_discount");
    }
  } else if (!Number.isFinite(input.discountPercent) || input.discountPercent <= 0 || input.discountPercent > 100) {
    throw new Error("invalid_coupon_discount");
  }

  return db.transaction("rw", db.products, db.discountCoupons, async () => {
    const batchId = newId();
    const createdAtIso = new Date().toISOString();
    const [products, existingCoupons] = await Promise.all([
      db.products.toArray(),
      db.discountCoupons.toArray(),
    ]);
    const existingCodes = new Set([
      ...products.map((product) => product.barcode),
      ...existingCoupons.map((coupon) => coupon.code),
    ]);
    const generatedCodes = new Set<string>();
    const coupons: DiscountCoupon[] = [];
    for (let index = 0; index < input.count; index += 1) {
      let code = "";
      for (let attempt = 0; attempt < 5; attempt += 1) {
        code = `${COUPON_CODE_PREFIX}${newId().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
        if (!existingCodes.has(code) && !generatedCodes.has(code)) break;
        code = "";
      }
      if (!code) throw new Error("coupon_code_generation_failed");
      generatedCodes.add(code);
      const base = {
        id: newId(),
        batchId,
        code,
        store: input.store,
        status: "available" as const,
        createdAtIso,
      };
      coupons.push(input.discountType === "fixed"
        ? { ...base, discountType: "fixed", discountPiastres: input.discountPiastres }
        : { ...base, discountType: "percent", discountPercent: input.discountPercent });
    }

    await db.discountCoupons.bulkAdd(coupons);
    return coupons;
  });
}

export async function findCouponByCode(code: string): Promise<DiscountCoupon | undefined> {
  return db.discountCoupons.where("code").equals(normalizeCouponCode(code)).first();
}

export async function listDiscountCoupons(): Promise<DiscountCoupon[]> {
  const coupons = await db.discountCoupons.toArray();
  return coupons.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}
