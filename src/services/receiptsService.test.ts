import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { CartLine, Product, StockMove } from "../shop";
import { db } from "./db";
import { saveReceipt } from "./receiptsService";

const product: Product = {
  id: "product-1",
  barcode: "12345",
  name: "منتج",
  pricePiastres: 10_000,
  costPiastres: 6000,
  createdAtIso: "2026-11-10T00:00:00.000Z",
};
const line: CartLine = {
  productId: product.id,
  barcode: product.barcode,
  name: product.name,
  pricePiastres: product.pricePiastres,
  qty: 1,
};
const stockMove: StockMove = {
  id: "stock-1",
  productId: product.id,
  type: "in",
  qty: 2,
  createdAtIso: "2026-11-10T00:00:00.000Z",
};

beforeEach(async () => {
  await Promise.all([
    db.products.clear(),
    db.receipts.clear(),
    db.stockMoves.clear(),
    db.settings.clear(),
    db.discountCoupons.clear(),
  ]);
  await db.products.put(product);
  await db.stockMoves.put(stockMove);
  await db.discountCoupons.put({
    id: "coupon-1",
    batchId: "batch-1",
    code: "CPN-AAAAAAAAAAAAAAAA",
    store: "alban_sharaf",
    status: "available",
    discountType: "fixed",
    discountPiastres: 2500,
    createdAtIso: "2026-11-10T00:00:00.000Z",
  });
});

describe("saveReceipt with a coupon", () => {
  it("saves the discount and redeems the coupon atomically only once", async () => {
    const receipt = await saveReceipt({ lines: [line], paymentMethod: "cash", couponId: "coupon-1" });

    expect(receipt).toMatchObject({
      subtotalPiastres: 10_000,
      discountPiastres: 2500,
      totalPiastres: 7500,
      couponId: "coupon-1",
      couponCode: "CPN-AAAAAAAAAAAAAAAA",
      couponStore: "alban_sharaf",
    });
    await expect(db.discountCoupons.get("coupon-1")).resolves.toMatchObject({
      status: "redeemed",
      redeemedReceiptId: receipt.id,
    });

    await expect(saveReceipt({ lines: [line], paymentMethod: "cash", couponId: "coupon-1" }))
      .rejects.toThrow("coupon_not_available");
    await expect(db.receipts.count()).resolves.toBe(1);
  });
});
