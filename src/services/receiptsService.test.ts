import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { CartLine, Product, SaleReturn, StockMove } from "../shop";
import { db } from "./db";
import { saveReceipt, updateReceipt } from "./receiptsService";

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

describe("updateReceipt", () => {
  it("updates sale lines, payment, and note while synchronizing stock moves", async () => {
    const saved = await saveReceipt({ lines: [line], paymentMethod: "cash" });
    const updated = await updateReceipt({
      receiptId: saved.id,
      lines: [{ productId: product.id, qty: 2, pricePiastres: 12_000 }],
      paymentMethod: "vodafone",
      note: "تم تصحيح الكمية",
    });

    expect(updated).toMatchObject({
      number: saved.number,
      totalPiastres: 24_000,
      paymentMethod: "vodafone",
      note: "تم تصحيح الكمية",
      updatedAtIso: expect.any(String),
    });
    expect(updated.lines[0]).toMatchObject({
      qty: 2,
      pricePiastres: 12_000,
      costPiastres: product.costPiastres,
    });
    await expect(db.stockMoves.where("refReceiptId").equals(saved.id).toArray()).resolves.toMatchObject([
      { type: "sale", qty: 2 },
    ]);
  });

  it("rejects edits that exceed stock or reduce sale quantity below linked returns", async () => {
    const saved = await saveReceipt({ lines: [line], paymentMethod: "cash" });
    await expect(updateReceipt({
      receiptId: saved.id,
      lines: [{ productId: product.id, qty: 3, pricePiastres: 10_000 }],
      paymentMethod: "cash",
    })).rejects.toThrow("insufficient_stock");

    const linkedReturn: SaleReturn = {
      id: "return-1",
      number: 1,
      receiptId: saved.id,
      lines: [{
        productId: product.id,
        barcode: product.barcode,
        name: product.name,
        pricePiastres: product.pricePiastres,
        qty: 1,
      }],
      totalPiastres: product.pricePiastres,
      paymentMethod: "cash",
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    await db.returns.put(linkedReturn);
    await db.products.put({ ...product, id: "product-2", barcode: "67890" });
    await db.stockMoves.put({ ...stockMove, id: "stock-2", productId: "product-2" });
    await expect(updateReceipt({
      receiptId: saved.id,
      lines: [{ productId: "product-2", qty: 1, pricePiastres: 10_000 }],
      paymentMethod: "cash",
    })).rejects.toThrow("receipt_below_returned_qty");
  });

  it("preserves the applied discount amount when editing a legacy discounted receipt", async () => {
    const legacyReceipt = {
      id: "legacy-receipt",
      number: 2,
      lines: [line],
      subtotalPiastres: 10_000,
      discountPercent: 10,
      totalPiastres: 9000,
      paymentMethod: "cash" as const,
      createdAtIso: "2026-11-09T00:00:00.000Z",
    };
    await db.receipts.put(legacyReceipt);
    await db.stockMoves.put({
      ...stockMove,
      id: "legacy-sale",
      qty: 1,
      type: "sale",
      refReceiptId: legacyReceipt.id,
    });

    const updated = await updateReceipt({
      receiptId: legacyReceipt.id,
      lines: [{ productId: product.id, qty: 1, pricePiastres: 12_000 }],
      paymentMethod: "cash",
    });
    expect(updated).toMatchObject({
      discountPiastres: 1000,
      subtotalPiastres: 12_000,
      totalPiastres: 11_000,
    });
  });
});
