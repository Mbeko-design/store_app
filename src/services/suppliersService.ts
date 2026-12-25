import type { Supplier, SupplierInvoice, SupplierPayment } from "../shop/types";
import { newId } from "../utils/labels";
import { db } from "./db";

/** Suppliers directory + supplier payment records (deducted from the daily drawer). */

function normalizeName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 80) throw new Error("invalid_supplier");
  return name;
}

function normalizeOptional(value: string | undefined, maxLength: number): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  if (text.length > maxLength) throw new Error("invalid_supplier_details");
  return text;
}

async function assertNameUnique(name: string, currentId?: string): Promise<void> {
  const all = await db.suppliers.toArray();
  const key = name.toLocaleLowerCase("ar");
  if (all.some((supplier) => supplier.id !== currentId && supplier.name.toLocaleLowerCase("ar") === key)) {
    throw new Error("duplicate_supplier");
  }
}

export async function listSuppliers(): Promise<Supplier[]> {
  const suppliers = await db.suppliers.toArray();
  return suppliers.sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

export async function getSupplier(id: string): Promise<Supplier | undefined> {
  return db.suppliers.get(id);
}

export interface CreateSupplierInput {
  name: string;
  phone?: string;
  note?: string;
}

export async function createSupplier(input: CreateSupplierInput): Promise<Supplier> {
  const name = normalizeName(input.name);
  const phone = normalizeOptional(input.phone, 30);
  const note = normalizeOptional(input.note, 200);
  return db.transaction("rw", db.suppliers, async () => {
    await assertNameUnique(name);
    const supplier: Supplier = {
      id: newId(),
      name,
      ...(phone ? { phone } : {}),
      ...(note ? { note } : {}),
      createdAtIso: new Date().toISOString(),
    };
    await db.suppliers.put(supplier);
    return supplier;
  });
}

export async function updateSupplier(
  id: string,
  patch: { name?: string; phone?: string; note?: string },
): Promise<Supplier> {
  return db.transaction("rw", db.suppliers, async () => {
    const existing = await db.suppliers.get(id);
    if (!existing) throw new Error("supplier_not_found");
    const name = patch.name !== undefined ? normalizeName(patch.name) : existing.name;
    if (patch.name !== undefined) await assertNameUnique(name, id);
    const phone = patch.phone !== undefined ? normalizeOptional(patch.phone, 30) : existing.phone;
    const note = patch.note !== undefined ? normalizeOptional(patch.note, 200) : existing.note;
    const updated: Supplier = {
      id: existing.id,
      name,
      ...(phone ? { phone } : {}),
      ...(note ? { note } : {}),
      createdAtIso: existing.createdAtIso,
    };
    await db.suppliers.put(updated);
    return updated;
  });
}

export interface RecordSupplierPaymentInput {
  invoiceId: string;
  amountPiastres: number;
  note?: string;
}

export async function recordSupplierPayment(
  input: RecordSupplierPaymentInput,
): Promise<{ payment: SupplierPayment; invoice: SupplierInvoice }> {
  if (!input.invoiceId) throw new Error("invoice_not_found");
  if (!Number.isSafeInteger(input.amountPiastres) || input.amountPiastres <= 0) {
    throw new Error("invalid_payment_amount");
  }
  const note = normalizeOptional(input.note, 200);

  return db.transaction("rw", db.supplierInvoices, db.supplierPayments, db.suppliers, async () => {
    const invoice = await db.supplierInvoices.get(input.invoiceId);
    if (!invoice) throw new Error("invoice_not_found");
    if (invoice.remainingPiastres <= 0) throw new Error("invoice_already_paid");
    if (input.amountPiastres > invoice.remainingPiastres) throw new Error("payment_exceeds_remaining");

    let supplierId = invoice.supplierId;
    if (!supplierId) {
      const suppliers = await db.suppliers.toArray();
      let supplier = suppliers.find((item) => item.name === invoice.supplierName.trim());
      if (!supplier) {
        supplier = {
          id: newId(),
          name: invoice.supplierName.trim() || "مورد",
          createdAtIso: invoice.createdAtIso,
        };
        await db.suppliers.put(supplier);
      }
      supplierId = supplier.id;
    }

    const nowIso = new Date().toISOString();
    const payment: SupplierPayment = {
      id: newId(),
      supplierId,
      invoiceId: invoice.id,
      amountPiastres: input.amountPiastres,
      ...(note ? { note } : {}),
      createdAtIso: nowIso,
    };
    const updatedInvoice: SupplierInvoice = {
      ...invoice,
      supplierId,
      paidPiastres: invoice.paidPiastres + input.amountPiastres,
      remainingPiastres: invoice.remainingPiastres - input.amountPiastres,
    };
    await db.supplierPayments.put(payment);
    await db.supplierInvoices.put(updatedInvoice);
    return { payment, invoice: updatedInvoice };
  });
}

export async function listSupplierPayments(): Promise<SupplierPayment[]> {
  const payments = await db.supplierPayments.toArray();
  return payments.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}
