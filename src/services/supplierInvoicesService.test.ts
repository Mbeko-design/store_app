import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { Product } from "../shop/types";
import { db } from "./db";
import { saveSupplierInvoice, saveSupplierReturn } from "./supplierInvoicesService";
import { stockOnHand } from "../shop/stock";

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
    db.supplierReturns.clear(),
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

describe("saveSupplierReturn", () => {
  it("returns qty to the supplier: stock down, capital down, payable down", async () => {
    await db.products.put(existingProduct);
    const invoice = await saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{
        productId: existingProduct.id,
        qty: 3,
        unitCostPiastres: 7_500,
      }],
      paidPiastres: 5_000,
    });

    const result = await saveSupplierReturn({
      invoiceId: invoice.id,
      lines: [{ productId: existingProduct.id, unitCostPiastres: 7_500, qty: 1 }],
      note: "بضاعة تالفة",
    });

    expect(result.returnRecord).toMatchObject({
      number: 1,
      invoiceId: invoice.id,
      totalPiastres: 7_500,
      note: "بضاعة تالفة",
    });
    expect(result.invoice).toMatchObject({
      returnedPiastres: 7_500,
      paidPiastres: 5_000,
      remainingPiastres: 10_000,
    });
    const moves = await db.stockMoves.where("productId").equals(existingProduct.id).toArray();
    expect(stockOnHand(moves, existingProduct.id)).toBe(2);
    expect(moves).toContainEqual(expect.objectContaining({
      type: "adjust",
      qty: -1,
      refSupplierReturnId: result.returnRecord.id,
    }));
    await expect(db.supplierReturns.count()).resolves.toBe(1);
  });

  it("turns the remaining balance into supplier credit when returns exceed what is unpaid", async () => {
    await db.products.put(existingProduct);
    const invoice = await saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{ productId: existingProduct.id, qty: 2, unitCostPiastres: 7_000 }],
      paidPiastres: 14_000,
    });

    const result = await saveSupplierReturn({
      invoiceId: invoice.id,
      lines: [{ productId: existingProduct.id, unitCostPiastres: 7_000, qty: 1 }],
    });

    expect(result.invoice.returnedPiastres).toBe(7_000);
    expect(result.invoice.remainingPiastres).toBe(-7_000);
  });

  it("enforces cumulative returned quantities and available stock", async () => {
    await db.products.put(existingProduct);
    const invoice = await saveSupplierInvoice({
      supplierName: "المورد",
      lines: [{ productId: existingProduct.id, qty: 2, unitCostPiastres: 7_000 }],
      paidPiastres: 0,
    });

    await expect(saveSupplierReturn({
      invoiceId: invoice.id,
      lines: [{ productId: existingProduct.id, unitCostPiastres: 7_000, qty: 3 }],
    })).rejects.toThrow("return_qty_exceeded");

    await saveSupplierReturn({
      invoiceId: invoice.id,
      lines: [{ productId: existingProduct.id, unitCostPiastres: 7_000, qty: 1 }],
    });

    await expect(saveSupplierReturn({
      invoiceId: invoice.id,
      lines: [{ productId: existingProduct.id, unitCostPiastres: 7_000, qty: 2 }],
    })).rejects.toThrow("return_qty_exceeded");

    await db.stockMoves.put({
      id: "sale-move",
      productId: existingProduct.id,
      type: "sale",
      qty: 1,
      createdAtIso: new Date().toISOString(),
    });
    await expect(saveSupplierReturn({
      invoiceId: invoice.id,
      lines: [{ productId: existingProduct.id, unitCostPiastres: 7_000, qty: 1 }],
    })).rejects.toThrow("insufficient_stock");
  });
});
