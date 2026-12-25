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
    db.supplierPayments.clear(),
    db.suppliers.clear(),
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
    await expect(db.suppliers.count()).resolves.toBe(0);
    await expect(db.supplierPayments.count()).resolves.toBe(0);
  });

  it("links a new invoice to an existing supplier and records the paid amount", async () => {
    const supplier = {
      id: "supplier-1",
      name: "مورد الشواحن",
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    await db.suppliers.put(supplier);
    await db.products.put(existingProduct);

    const invoice = await saveSupplierInvoice({
      supplierId: supplier.id,
      dueDateIso: "2026-12-01T12:00:00.000Z",
      reference: "INV-1",
      lines: [{
        productId: existingProduct.id,
        qty: 2,
        unitCostPiastres: 9_000,
      }],
      paidPiastres: 5_000,
    });

    expect(invoice).toMatchObject({
      supplierId: supplier.id,
      supplierName: supplier.name,
      reference: "INV-1",
      dueDateIso: "2026-12-01T12:00:00.000Z",
      totalPiastres: 18_000,
      paidPiastres: 5_000,
      remainingPiastres: 13_000,
    });
    await expect(db.products.get(existingProduct.id)).resolves.toMatchObject({
      supplierId: supplier.id,
      costPiastres: 9_000,
    });
    await expect(db.supplierPayments.toArray()).resolves.toEqual([
      expect.objectContaining({
        supplierId: supplier.id,
        invoiceId: invoice.id,
        amountPiastres: 5_000,
      }),
    ]);
  });

  it("rejects an invoice whose wholesale price is higher than the sell price", async () => {
    await expect(saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{
        barcode: "NEW-HIGH",
        name: "سماعة",
        pricePiastres: 6_000,
        qty: 1,
        unitCostPiastres: 7_000,
      }],
      paidPiastres: 0,
    })).rejects.toThrow("cost_exceeds_price");

    await expect(db.products.count()).resolves.toBe(0);
    await expect(db.supplierInvoices.count()).resolves.toBe(0);
    await expect(db.suppliers.count()).resolves.toBe(0);
  });

  it("rejects a cost above the existing product's sell price", async () => {
    await db.products.put(existingProduct);
    await expect(saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{
        barcode: existingProduct.barcode,
        qty: 1,
        unitCostPiastres: existingProduct.pricePiastres + 100,
      }],
      paidPiastres: 0,
    })).rejects.toThrow("cost_exceeds_price");

    await expect(db.products.get(existingProduct.id)).resolves.toEqual(existingProduct);
    await expect(db.supplierInvoices.count()).resolves.toBe(0);
  });
});
