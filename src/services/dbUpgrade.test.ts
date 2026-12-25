import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";

describe("CashyDB v10 → v11 upgrade", () => {
  it("backfills suppliers, links products/invoices, and records existing paid amounts", async () => {
    const legacy = new Dexie("cashy");
    legacy.version(10).stores({
      accounts: "id, phone, createdAtIso, archivedAtIso",
      operations: "id, accountId, type, occurredAtIso, createdAtIso, [accountId+type]",
      settings: "key",
      profile: "id",
      products: "id, barcode, createdAtIso",
      receipts: "id, number, createdAtIso",
      returns: "id, number, createdAtIso, receiptId",
      stockMoves: "id, productId, createdAtIso, [productId+type], refReceiptId, refReturnId",
      shopAssets: "id, createdAtIso",
      supplierInvoices: "id, number, supplierName, createdAtIso",
      shopExpenses: "id, category, createdAtIso",
      fundContributions: "id, createdAtIso",
      discountCoupons: "id, &code, batchId, store, status, createdAtIso",
      shopCashAccounts: "id, provider, phone, createdAtIso, archivedAtIso",
      shopCashMoves: "id, kind, accountId, receiptId, returnId, createdAtIso",
    });
    await legacy.open();
    await legacy.table("products").bulkPut([
      {
        id: "prod-1",
        barcode: "BC-1",
        name: "شاحن",
        pricePiastres: 10_000,
        costPiastres: 5_000,
        createdAtIso: "2026-11-01T00:00:00.000Z",
      },
      {
        id: "prod-2",
        barcode: "BC-2",
        name: "كفر",
        pricePiastres: 5_000,
        costPiastres: 2_000,
        createdAtIso: "2026-11-01T00:00:00.000Z",
      },
    ]);
    await legacy.table("stockMoves").put({
      id: "move-1",
      productId: "prod-1",
      type: "in",
      qty: 3,
      supplierName: "مورد أ",
      createdAtIso: "2026-11-02T00:00:00.000Z",
    });
    await legacy.table("supplierInvoices").put({
      id: "inv-1",
      number: 1,
      supplierName: "مورد ب",
      lines: [{
        productId: "prod-2",
        name: "كفر",
        barcode: "BC-2",
        qty: 2,
        unitCostPiastres: 2_000,
        lineTotalPiastres: 4_000,
      }],
      totalPiastres: 4_000,
      paidPiastres: 1_500,
      remainingPiastres: 2_500,
      createdAtIso: "2026-11-03T00:00:00.000Z",
    });
    legacy.close();

    const { db } = await import("./db");
    const suppliers = await db.suppliers.toArray();
    expect(suppliers).toHaveLength(2);
    const byName = new Map(suppliers.map((supplier) => [supplier.name, supplier]));

    await expect(db.products.get("prod-1")).resolves.toMatchObject({
      supplierId: byName.get("مورد أ")?.id,
    });
    await expect(db.products.get("prod-2")).resolves.toMatchObject({
      supplierId: byName.get("مورد ب")?.id,
    });
    await expect(db.supplierInvoices.get("inv-1")).resolves.toMatchObject({
      supplierId: byName.get("مورد ب")?.id,
    });
    await expect(db.supplierPayments.toArray()).resolves.toEqual([
      expect.objectContaining({
        supplierId: byName.get("مورد ب")?.id,
        invoiceId: "inv-1",
        amountPiastres: 1_500,
        createdAtIso: "2026-11-03T00:00:00.000Z",
      }),
    ]);

    db.close();
    await db.delete();
  });
});
