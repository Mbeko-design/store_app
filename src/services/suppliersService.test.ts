import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { SupplierInvoice } from "../shop/types";
import { db } from "./db";
import {
  createSupplier,
  listSuppliers,
  listSupplierPayments,
  recordSupplierPayment,
  updateSupplier,
} from "./suppliersService";

const seedInvoice = (overrides: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
  id: "invoice-1",
  number: 1,
  supplierId: "supplier-1",
  supplierName: "مورد الشواحن",
  lines: [{
    productId: "product-1",
    name: "شاحن",
    barcode: "BC1",
    qty: 2,
    unitCostPiastres: 10_000,
    lineTotalPiastres: 20_000,
  }],
  totalPiastres: 20_000,
  paidPiastres: 12_000,
  remainingPiastres: 8_000,
  createdAtIso: "2026-11-10T00:00:00.000Z",
  ...overrides,
});

beforeEach(async () => {
  await Promise.all([
    db.suppliers.clear(),
    db.supplierPayments.clear(),
    db.supplierInvoices.clear(),
  ]);
});

describe("suppliersService", () => {
  it("trims names, ignores duplicates case-insensitively, and keeps optional details", async () => {
    const created = await createSupplier({ name: "  مورد الشواحن  ", phone: " 01012345678 ", note: "  أساسي " });
    expect(created).toMatchObject({ name: "مورد الشواحن", phone: "01012345678", note: "أساسي" });

    await expect(createSupplier({ name: "مورد الشواحن" })).rejects.toThrow("duplicate_supplier");
    await expect(createSupplier({ name: "   " })).rejects.toThrow("invalid_supplier");
    await expect(createSupplier({ name: "أ".repeat(81) })).rejects.toThrow("invalid_supplier");
    await expect(createSupplier({ name: "آخر", phone: "1".repeat(31) })).rejects.toThrow("invalid_supplier_details");

    const latin = await createSupplier({ name: "Alpha" });
    await expect(createSupplier({ name: "alpha" })).rejects.toThrow("duplicate_supplier");
    expect(latin.name).toBe("Alpha");

    const listed = await listSuppliers();
    expect(listed.map((supplier) => supplier.name)).toEqual(expect.arrayContaining(["Alpha", "مورد الشواحن"]));
  });

  it("updates a supplier and rejects renaming to another supplier's name", async () => {
    const first = await createSupplier({ name: "مورد أول" });
    const second = await createSupplier({ name: "مورد ثان" });

    const updated = await updateSupplier(first.id, { name: "مورد أول معدل", phone: "", note: "ملاحظة" });
    expect(updated).toEqual({
      id: first.id,
      name: "مورد أول معدل",
      note: "ملاحظة",
      createdAtIso: first.createdAtIso,
    });

    await expect(updateSupplier(second.id, { name: "مورد أول معدل" })).rejects.toThrow("duplicate_supplier");
    await expect(updateSupplier("missing", { name: "أي اسم" })).rejects.toThrow("supplier_not_found");
  });

  it("records partial then full payments and enforces the remaining balance", async () => {
    await db.suppliers.put({
      id: "supplier-1",
      name: "مورد الشواحن",
      createdAtIso: "2026-11-10T00:00:00.000Z",
    });
    await db.supplierInvoices.put(seedInvoice());

    const partial = await recordSupplierPayment({
      invoiceId: "invoice-1",
      amountPiastres: 3_000,
      note: "دفعة أولى",
    });
    expect(partial.payment).toMatchObject({
      supplierId: "supplier-1",
      invoiceId: "invoice-1",
      amountPiastres: 3_000,
      note: "دفعة أولى",
    });
    expect(partial.invoice).toMatchObject({ paidPiastres: 15_000, remainingPiastres: 5_000 });

    await expect(
      recordSupplierPayment({ invoiceId: "invoice-1", amountPiastres: 5_001 }),
    ).rejects.toThrow("payment_exceeds_remaining");
    await expect(
      recordSupplierPayment({ invoiceId: "invoice-1", amountPiastres: 0 }),
    ).rejects.toThrow("invalid_payment_amount");
    await expect(
      recordSupplierPayment({ invoiceId: "invoice-1", amountPiastres: 1.5 }),
    ).rejects.toThrow("invalid_payment_amount");
    await expect(
      recordSupplierPayment({ invoiceId: "missing", amountPiastres: 100 }),
    ).rejects.toThrow("invoice_not_found");

    const final = await recordSupplierPayment({ invoiceId: "invoice-1", amountPiastres: 5_000 });
    expect(final.invoice).toMatchObject({ paidPiastres: 20_000, remainingPiastres: 0 });

    await expect(
      recordSupplierPayment({ invoiceId: "invoice-1", amountPiastres: 100 }),
    ).rejects.toThrow("invoice_already_paid");

    await expect(db.supplierPayments.count()).resolves.toBe(2);
    const payments = await listSupplierPayments();
    expect(payments[0]?.amountPiastres).toBe(5_000);
    expect(payments[1]?.amountPiastres).toBe(3_000);
  });

  it("links a legacy invoice to a supplier and creates the supplier when missing", async () => {
    const legacy: SupplierInvoice = seedInvoice({ supplierId: undefined, supplierName: "مورد قديم" });
    delete legacy.supplierId;
    await db.supplierInvoices.put(legacy);

    const { payment, invoice } = await recordSupplierPayment({
      invoiceId: legacy.id,
      amountPiastres: 1_000,
    });

    const suppliers = await db.suppliers.toArray();
    expect(suppliers).toEqual([
      expect.objectContaining({ name: "مورد قديم", createdAtIso: legacy.createdAtIso }),
    ]);
    expect(invoice.supplierId).toBe(suppliers[0]?.id);
    expect(payment.supplierId).toBe(suppliers[0]?.id);
  });
});
