import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { Receipt } from "../shop";
import { db } from "./db";
import { saveReturn } from "./returnsService";

const receipt: Receipt = {
  id: "receipt-source",
  number: 10,
  lines: [{
    productId: "product-1",
    barcode: "12345",
    name: "منتج",
    pricePiastres: 10_000,
    costPiastres: 6000,
    qty: 2,
  }],
  totalPiastres: 20_000,
  paymentMethod: "cash",
  createdAtIso: "2026-11-10T00:00:00.000Z",
};

beforeEach(async () => {
  await Promise.all([
    db.receipts.clear(),
    db.returns.clear(),
    db.stockMoves.clear(),
    db.settings.clear(),
  ]);
  await db.receipts.put(receipt);
});

describe("saveReturn", () => {
  it("requires a source receipt and keeps sales unchanged when none is selected", async () => {
    await expect(saveReturn({
      receiptId: "",
      lines: [{ productId: "product-1", qty: 1 }],
      paymentMethod: "cash",
    })).rejects.toThrow("source_receipt_required");
    await expect(db.returns.count()).resolves.toBe(0);
    await expect(db.stockMoves.count()).resolves.toBe(0);
  });

  it("links returned items to the source receipt and records the note", async () => {
    const record = await saveReturn({
      receiptId: receipt.id,
      lines: [{ productId: "product-1", qty: 1 }],
      paymentMethod: "vodafone",
      note: "استبدال بقطعة أخرى",
    });

    expect(record).toMatchObject({
      receiptId: receipt.id,
      totalPiastres: 10_000,
      note: "استبدال بقطعة أخرى",
    });
    await expect(db.stockMoves.toArray()).resolves.toMatchObject([{
      type: "return",
      refReceiptId: receipt.id,
      refReturnId: record.id,
    }]);
  });

  it("deducts the receipt's allocated discount from the return value", async () => {
    const discountedReceipt: Receipt = {
      ...receipt,
      subtotalPiastres: 20_000,
      discountPiastres: 2000,
      totalPiastres: 18_000,
    };
    await db.receipts.put(discountedReceipt);

    const first = await saveReturn({
      receiptId: receipt.id,
      lines: [{ productId: "product-1", qty: 1 }],
      paymentMethod: "cash",
    });
    const second = await saveReturn({
      receiptId: receipt.id,
      lines: [{ productId: "product-1", qty: 1 }],
      paymentMethod: "cash",
    });

    expect(first).toMatchObject({ totalPiastres: 9000, lines: [{ discountPiastres: 1000 }] });
    expect(second).toMatchObject({ totalPiastres: 9000, lines: [{ discountPiastres: 1000 }] });
  });

  it("rejects products absent from the source receipt and quantity over the source sale", async () => {
    await expect(saveReturn({
      receiptId: receipt.id,
      lines: [{ productId: "different-product", qty: 1 }],
      paymentMethod: "cash",
    })).rejects.toThrow("product_not_in_source_receipt");

    await expect(saveReturn({
      receiptId: receipt.id,
      lines: [{ productId: "product-1", qty: 3 }],
      paymentMethod: "cash",
    })).rejects.toThrow("return_qty_exceeded");
    await expect(db.returns.count()).resolves.toBe(0);
  });
});
