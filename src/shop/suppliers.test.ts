import { describe, expect, it } from "vitest";
import {
  groupStockRowsBySupplier,
  invoicesForSupplier,
  paymentsForSupplier,
  supplierGroupStats,
  supplierInvoiceBelongsTo,
  supplierPaymentRecordsTotal,
  supplierReturnableLines,
  UNASSIGNED_SUPPLIER_KEY,
} from "./suppliers";
import { supplierOutstanding } from "./sales";
import type { StockRow } from "./stock";
import type { Product, Supplier, SupplierInvoice, SupplierPayment, SupplierReturn } from "./types";

const supplierA: Supplier = {
  id: "supplier-a",
  name: "مورد أ",
  createdAtIso: "2026-11-01T00:00:00.000Z",
};
const supplierB: Supplier = {
  id: "supplier-b",
  name: "مورد ب",
  createdAtIso: "2026-11-01T00:00:00.000Z",
};

const row = (
  id: string,
  supplierId: string | undefined,
  stock: number,
  pricePiastres: number,
  costPiastres: number,
): StockRow => {
  const product: Product = {
    id,
    barcode: `BC-${id}`,
    name: `منتج ${id}`,
    pricePiastres,
    costPiastres,
    ...(supplierId ? { supplierId } : {}),
    createdAtIso: "2026-11-01T00:00:00.000Z",
  };
  return { product, stock, status: stock <= 0 ? "out" : "ok" };
};

const invoice = (overrides: Partial<SupplierInvoice>): SupplierInvoice => ({
  id: "invoice-1",
  number: 1,
  supplierName: supplierA.name,
  lines: [{
    productId: "p1",
    name: "منتج",
    barcode: "BC",
    qty: 1,
    unitCostPiastres: 1_000,
    lineTotalPiastres: 1_000,
  }],
  totalPiastres: 10_000,
  paidPiastres: 4_000,
  remainingPiastres: 6_000,
  createdAtIso: "2026-11-02T00:00:00.000Z",
  ...overrides,
});

describe("supplier helpers", () => {
  it("groups stock rows by supplier and puts unlinked products in one unassigned group", () => {
    const rows = [
      row("p1", supplierA.id, 3, 5_000, 2_000),
      row("p2", supplierB.id, 2, 4_000, 1_000),
      row("p3", undefined, 5, 1_000, 400),
      row("p4", "missing", 1, 2_000, 500),
    ];
    const groups = groupStockRowsBySupplier(rows, [supplierB, supplierA]);
    expect(groups.map((group) => group.key)).toEqual([
      supplierA.id,
      supplierB.id,
      UNASSIGNED_SUPPLIER_KEY,
    ]);
    expect(groups[0]?.rows.map((item) => item.product.id)).toEqual(["p1"]);
    expect(groups[2]?.rows.map((item) => item.product.id)).toEqual(["p3", "p4"]);
    expect(groups[2]?.supplier).toBeUndefined();
  });

  it("computes per-supplier product counts, stock costs/values, and outstanding balances", () => {
    const rows = [
      row("p1", supplierA.id, 3, 5_000, 2_000),
      row("p2", supplierA.id, -2, 5_000, 2_000),
      row("p3", undefined, 5, 1_000, 400),
    ];
    const invoices = [
      invoice({ id: "i1", supplierId: supplierA.id, remainingPiastres: 6_000 }),
      invoice({ id: "i2", supplierId: undefined, supplierName: supplierA.name, remainingPiastres: 2_000 }),
      invoice({ id: "i3", supplierId: supplierB.id, supplierName: supplierB.name, remainingPiastres: 9_000 }),
      invoice({ id: "i4", supplierId: supplierA.id, remainingPiastres: 0 }),
      invoice({ id: "i5", supplierId: "unknown", supplierName: "غير موجود", remainingPiastres: 7_000 }),
    ];

    const groups = supplierGroupStats(rows, [supplierB, supplierA], invoices);
    expect(groups.map((group) => group.key)).toEqual([
      supplierA.id,
      supplierB.id,
      UNASSIGNED_SUPPLIER_KEY,
    ]);

    const groupA = groups.find((group) => group.key === supplierA.id);
    expect(groupA).toMatchObject({
      productCount: 2,
      pieces: 1,
      stockCostPiastres: 6_000,
      stockValuePiastres: 15_000,
      outstandingPiastres: 8_000,
    });

    const groupB = groups.find((group) => group.key === supplierB.id);
    expect(groupB).toMatchObject({ productCount: 0, pieces: 0, outstandingPiastres: 9_000 });

    const unassigned = groups.find((group) => group.key === UNASSIGNED_SUPPLIER_KEY);
    expect(unassigned).toMatchObject({
      productCount: 1,
      pieces: 5,
      stockCostPiastres: 2_000,
      stockValuePiastres: 5_000,
      outstandingPiastres: 0,
    });
  });

  it("matches legacy invoices by supplier name and sums totals", () => {
    const linked = invoice({ id: "i1", supplierId: supplierA.id });
    const legacy = invoice({ id: "i2", supplierId: undefined, supplierName: supplierA.name });
    const other = invoice({ id: "i3", supplierId: supplierB.id, supplierName: supplierB.name });

    expect(supplierInvoiceBelongsTo(linked, supplierA)).toBe(true);
    expect(supplierInvoiceBelongsTo(legacy, supplierA)).toBe(true);
    expect(supplierInvoiceBelongsTo(other, supplierA)).toBe(false);
    expect(invoicesForSupplier([linked, legacy, other], supplierA)).toHaveLength(2);
    expect(supplierOutstanding([linked, legacy])).toBe(12_000);
  });

  it("filters payments and totals their recorded amounts", () => {
    const payments: SupplierPayment[] = [
      { id: "pay1", supplierId: supplierA.id, amountPiastres: 3_000, createdAtIso: "2026-11-03T00:00:00.000Z" },
      { id: "pay2", supplierId: supplierB.id, amountPiastres: 5_000, createdAtIso: "2026-11-04T00:00:00.000Z" },
      { id: "pay3", supplierId: supplierA.id, amountPiastres: 2_000, createdAtIso: "2026-11-05T00:00:00.000Z" },
    ];
    expect(paymentsForSupplier(payments, supplierA.id).map((payment) => payment.id)).toEqual(["pay1", "pay3"]);
    expect(supplierPaymentRecordsTotal(paymentsForSupplier(payments, supplierA.id))).toBe(5_000);
    expect(supplierPaymentRecordsTotal(payments)).toBe(10_000);
  });

  it("computes returnable invoice lines after previous supplier returns", () => {
    const source = invoice({
      id: "inv-return",
      lines: [
        { productId: "p1", name: "منتج أ", barcode: "A", qty: 4, unitCostPiastres: 2_000, lineTotalPiastres: 8_000 },
        { productId: "p2", name: "منتج ب", barcode: "B", qty: 2, unitCostPiastres: 1_000, lineTotalPiastres: 2_000 },
      ],
      totalPiastres: 10_000,
      paidPiastres: 0,
      remainingPiastres: 10_000,
    });
    const returns: SupplierReturn[] = [{
      id: "sr1",
      number: 1,
      invoiceId: source.id,
      supplierName: supplierA.name,
      lines: [
        { productId: "p1", name: "منتج أ", barcode: "A", qty: 1, unitCostPiastres: 2_000, lineTotalPiastres: 2_000 },
        { productId: "p2", name: "منتج ب", barcode: "B", qty: 2, unitCostPiastres: 1_000, lineTotalPiastres: 2_000 },
      ],
      totalPiastres: 4_000,
      createdAtIso: "2026-11-06T00:00:00.000Z",
    }];

    const returnable = supplierReturnableLines(source, returns);
    expect(returnable).toHaveLength(1);
    expect(returnable[0]).toMatchObject({
      productId: "p1",
      purchasedQty: 4,
      returnedQty: 1,
      returnableQty: 3,
    });
  });

  it("allows a supplier credit (negative outstanding) after returns exceed unpaid balances", () => {
    const invoiceWithCredit = invoice({ remainingPiastres: -4_000 });
    const other = invoice({ id: "inv-other", remainingPiastres: 10_000 });
    expect(supplierOutstanding([invoiceWithCredit])).toBe(-4_000);
    expect(supplierOutstanding([invoiceWithCredit, other])).toBe(6_000);
  });
});
