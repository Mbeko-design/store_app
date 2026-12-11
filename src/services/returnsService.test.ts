import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { Receipt, SaleReturn, ShopCashAccount } from "../shop";
import { db } from "./db";
import { excludeLegacyReturnFromReports, linkLegacyReturn, saveReturn } from "./returnsService";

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
const vodafoneAccount: ShopCashAccount = {
  id: "shop-vodafone-1",
  name: "رقم المحل",
  provider: "vodafone",
  phone: "01012345678",
  openingBalancePiastres: 10_000,
  createdAtIso: "2026-11-01T00:00:00.000Z",
};

beforeEach(async () => {
  await Promise.all([
    db.receipts.clear(),
    db.returns.clear(),
    db.stockMoves.clear(),
    db.settings.clear(),
    db.shopCashAccounts.clear(),
    db.shopCashMoves.clear(),
  ]);
  await db.receipts.put(receipt);
  await db.shopCashAccounts.put(vodafoneAccount);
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
      cashAccountId: vodafoneAccount.id,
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

describe("legacy return reconciliation", () => {
  const legacyReturn: SaleReturn = {
    id: "legacy-return",
    number: 5,
    lines: [{
      productId: "product-1",
      barcode: "12345",
      name: "منتج",
      pricePiastres: 10_000,
      costPiastres: 6000,
      qty: 1,
    }],
    totalPiastres: 10_000,
    paymentMethod: "cash",
    createdAtIso: "2026-11-10T01:00:00.000Z",
  };

  it("links a legacy return to its source receipt without changing its matching refund", async () => {
    await db.returns.put(legacyReturn);
    await db.stockMoves.put({
      id: "legacy-return-move",
      productId: "product-1",
      type: "return",
      qty: 1,
      refReturnId: legacyReturn.id,
      createdAtIso: legacyReturn.createdAtIso,
    });

    const linked = await linkLegacyReturn(legacyReturn.id, receipt.id);

    expect(linked).toMatchObject({ receiptId: receipt.id, totalPiastres: 10_000 });
    await expect(db.stockMoves.get("legacy-return-move")).resolves.toMatchObject({
      refReceiptId: receipt.id,
      refReturnId: legacyReturn.id,
    });
  });

  it("refuses to link a legacy return if the source discount changes its actual refund", async () => {
    await db.receipts.put({
      ...receipt,
      subtotalPiastres: 20_000,
      discountPiastres: 2000,
      totalPiastres: 18_000,
    });
    await db.returns.put(legacyReturn);

    await expect(linkLegacyReturn(legacyReturn.id, receipt.id)).rejects.toThrow("legacy_return_amount_mismatch");
    const unchanged = await db.returns.get(legacyReturn.id);
    expect(unchanged).not.toHaveProperty("receiptId");
    expect(unchanged?.totalPiastres).toBe(10_000);
  });

  it("excludes an erroneous legacy return from financial reports but preserves its stock history", async () => {
    await db.returns.put(legacyReturn);
    await db.stockMoves.put({
      id: "legacy-return-move",
      productId: "product-1",
      type: "return",
      qty: 1,
      refReturnId: legacyReturn.id,
      createdAtIso: legacyReturn.createdAtIso,
    });

    const excluded = await excludeLegacyReturnFromReports(legacyReturn.id);

    expect(excluded).toMatchObject({
      voidReason: expect.stringContaining("استبعاد مالي"),
    });
    await expect(db.stockMoves.get("legacy-return-move")).resolves.toMatchObject({ qty: 1, type: "return" });
    await expect(excludeLegacyReturnFromReports(legacyReturn.id)).rejects.toThrow("return_already_voided");
  });
});
