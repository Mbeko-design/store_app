import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { Product } from "../shop/types";
import { db } from "./db";
import { saveSupplierInvoice } from "./supplierInvoicesService";

const existingProduct: Product = {
  id: "product-existing",
  barcode: "12345",
  name: "شاحن",
  pricePiastres: 15_000,
  costPiastres: 8_000,
  createdAtIso: "2026-11-10T00:00:00.000Z",
};

beforeEach(async () => {
  await Promise.all([
    db.products.clear(),
    db.stockMoves.clear(),
    db.supplierInvoices.clear(),
    db.settings.clear(),
  ]);
});

describe("saveSupplierInvoice", () => {
  it("registers new products from invoice details and stocks them", async () => {
    const invoice = await saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{
        barcode: "NEW-123",
        name: "سماعة",
        pricePiastres: 12_000,
        qty: 3,
        unitCostPiastres: 7_000,
      }],
      paidPiastres: 0,
    });

    await expect(db.products.toArray()).resolves.toMatchObject([{
      barcode: "NEW-123",
      name: "سماعة",
      pricePiastres: 12_000,
      costPiastres: 7_000,
    }]);
    await expect(db.stockMoves.toArray()).resolves.toMatchObject([{
      productId: invoice.lines[0]?.productId,
      type: "in",
      qty: 3,
      refSupplierInvoiceId: invoice.id,
    }]);
    expect(invoice.lines[0]).toMatchObject({
      name: "سماعة",
      barcode: "NEW-123",
      lineTotalPiastres: 21_000,
    });
  });

  it("matches an existing barcode automatically and adds stock without creating a product", async () => {
    await db.products.put(existingProduct);

    const invoice = await saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{
        barcode: "12345",
        qty: 4,
        unitCostPiastres: 7_500,
      }],
      paidPiastres: 0,
    });

    await expect(db.products.count()).resolves.toBe(1);
    await expect(db.products.get(existingProduct.id)).resolves.toMatchObject({
      costPiastres: 7_500,
    });
    await expect(db.stockMoves.toArray()).resolves.toMatchObject([
      { productId: existingProduct.id, type: "in", qty: 4, refSupplierInvoiceId: invoice.id },
    ]);
    expect(invoice.lines[0]).toMatchObject({
      productId: existingProduct.id,
      name: existingProduct.name,
    });
  });

  it("rolls back a newly registered product when invoice payment validation fails", async () => {
    await expect(saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{
        barcode: "NEW-123",
        name: "سماعة",
        pricePiastres: 12_000,
        qty: 1,
        unitCostPiastres: 7_000,
      }],
      paidPiastres: 8_000,
    })).rejects.toThrow("paid_exceeds_total");

    await expect(db.products.count()).resolves.toBe(0);
    await expect(db.supplierInvoices.count()).resolves.toBe(0);
    await expect(db.stockMoves.count()).resolves.toBe(0);
  });
});
