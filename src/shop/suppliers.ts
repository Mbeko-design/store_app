import type { StockRow } from "./stock";
import type { Supplier, SupplierInvoice, SupplierPayment, SupplierReturn } from "./types";

/** Route/group key for products that have no supplier. */
export const UNASSIGNED_SUPPLIER_KEY = "unassigned";

export interface SupplierGroupStats {
  key: string;
  supplier?: Supplier;
  productCount: number;
  pieces: number;
  stockCostPiastres: number;
  stockValuePiastres: number;
  outstandingPiastres: number;
}

export function supplierInvoiceBelongsTo(invoice: SupplierInvoice, supplier: Supplier): boolean {
  return invoice.supplierId === supplier.id ||
    (!invoice.supplierId && invoice.supplierName === supplier.name);
}

export function invoicesForSupplier(invoices: SupplierInvoice[], supplier: Supplier): SupplierInvoice[] {
  return invoices.filter((invoice) => supplierInvoiceBelongsTo(invoice, supplier));
}

export function paymentsForSupplier(payments: SupplierPayment[], supplierId: string): SupplierPayment[] {
  return payments.filter((payment) => payment.supplierId === supplierId);
}

/** Total actually-paid supplier amounts across the given payment records. */
export function supplierPaymentRecordsTotal(payments: SupplierPayment[]): number {
  return payments.reduce((sum, payment) => sum + payment.amountPiastres, 0);
}

export function supplierReturnsForInvoice(returns: SupplierReturn[], invoiceId: string): SupplierReturn[] {
  return returns.filter((record) => record.invoiceId === invoiceId);
}

export function supplierReturnsForSupplier(returns: SupplierReturn[], supplierId: string): SupplierReturn[] {
  return returns.filter((record) => record.supplierId === supplierId);
}

export interface ReturnableSupplierLine {
  key: string;
  productId: string;
  name: string;
  barcode: string;
  unitCostPiastres: number;
  purchasedQty: number;
  returnedQty: number;
  returnableQty: number;
}

/**
 * Invoice lines grouped by product + unit cost with previously returned qty
 * subtracted; only lines with a positive remaining returnable quantity.
 */
export function supplierReturnableLines(
  invoice: SupplierInvoice,
  returns: SupplierReturn[],
): ReturnableSupplierLine[] {
  const invoiceReturns = supplierReturnsForInvoice(returns, invoice.id);
  const groups = new Map<string, ReturnableSupplierLine>();
  for (const line of invoice.lines) {
    const key = `${line.productId}::${line.unitCostPiastres}`;
    const existing = groups.get(key);
    if (existing) {
      existing.purchasedQty += line.qty;
    } else {
      groups.set(key, {
        key,
        productId: line.productId,
        name: line.name,
        barcode: line.barcode,
        unitCostPiastres: line.unitCostPiastres,
        purchasedQty: line.qty,
        returnedQty: 0,
        returnableQty: 0,
      });
    }
  }
  for (const record of invoiceReturns) {
    for (const line of record.lines) {
      const key = `${line.productId}::${line.unitCostPiastres}`;
      const group = groups.get(key);
      if (group) group.returnedQty += line.qty;
    }
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      returnableQty: Math.max(0, group.purchasedQty - group.returnedQty),
    }))
    .filter((group) => group.returnableQty > 0);
}

export interface SupplierStockGroup {
  key: string;
  supplier?: Supplier;
  rows: StockRow[];
}

/** Group stock rows by their supplier (products with no supplier go to the unassigned group). */
export function groupStockRowsBySupplier(rows: StockRow[], suppliers: Supplier[]): SupplierStockGroup[] {
  const supplierById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  const groups = new Map<string, SupplierStockGroup>();
  for (const row of rows) {
    const supplier = row.product.supplierId ? supplierById.get(row.product.supplierId) : undefined;
    const key = supplier?.id ?? UNASSIGNED_SUPPLIER_KEY;
    let group = groups.get(key);
    if (!group) {
      group = { key, ...(supplier ? { supplier } : {}), rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.supplier && !b.supplier) return -1;
    if (!a.supplier && b.supplier) return 1;
    return (a.supplier?.name ?? "").localeCompare(b.supplier?.name ?? "", "ar");
  });
}

/**
 * Group active stock rows by supplier (plus one unassigned group for products
 * without a supplier) and attach deferred-payable outstanding balances.
 * Suppliers with no products still appear when they exist in the directory.
 */
export function supplierGroupStats(
  rows: StockRow[],
  suppliers: Supplier[],
  invoices: SupplierInvoice[],
): SupplierGroupStats[] {
  const supplierById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  const groups = new Map<string, SupplierGroupStats>();

  const ensureGroup = (key: string, supplier?: Supplier): SupplierGroupStats => {
    const existing = groups.get(key);
    if (existing) return existing;
    const created: SupplierGroupStats = {
      key,
      ...(supplier ? { supplier } : {}),
      productCount: 0,
      pieces: 0,
      stockCostPiastres: 0,
      stockValuePiastres: 0,
      outstandingPiastres: 0,
    };
    groups.set(key, created);
    return created;
  };

  for (const supplier of suppliers) ensureGroup(supplier.id, supplier);

  for (const row of rows) {
    const supplier = row.product.supplierId ? supplierById.get(row.product.supplierId) : undefined;
    const group = ensureGroup(supplier?.id ?? UNASSIGNED_SUPPLIER_KEY, supplier);
    const positiveStock = Math.max(0, row.stock);
    group.productCount += 1;
    group.pieces += row.stock;
    group.stockCostPiastres += (row.product.costPiastres ?? 0) * positiveStock;
    group.stockValuePiastres += row.product.pricePiastres * positiveStock;
  }

  for (const invoice of invoices) {
    if (invoice.remainingPiastres === 0) continue;
    const linked = invoice.supplierId ? supplierById.get(invoice.supplierId) : undefined;
    const fallback = !linked
      ? suppliers.find((supplier) => supplier.name === invoice.supplierName)
      : undefined;
    const supplier = linked ?? fallback;
    if (!supplier) continue;
    ensureGroup(supplier.id, supplier).outstandingPiastres += invoice.remainingPiastres;
  }

  return [...groups.values()].sort((a, b) => {
    if (a.supplier && !b.supplier) return -1;
    if (!a.supplier && b.supplier) return 1;
    return (a.supplier?.name ?? "").localeCompare(b.supplier?.name ?? "", "ar");
  });
}
