import { isWithin } from "../utils/dates";
import type {
  PaymentMethod,
  Product,
  Receipt,
  ReceiptLine,
  SaleReturn,
  SupplierInvoice,
  SupplierPayment,
} from "./types";

/**
 * Sales/report math — derived from saved receipts and return records.
 * UI receives these results and never contains aggregation formulas.
 */

/** Σ line totals of one receipt (recomputed — stored total is just a cache). */
export function receiptTotal(lines: ReceiptLine[]): number {
  return lines.reduce((sum, l) => sum + l.pricePiastres * l.qty, 0);
}

export function totalAfterDiscount(subtotalPiastres: number, discountPiastres: number): number {
  if (
    !Number.isSafeInteger(subtotalPiastres) ||
    subtotalPiastres < 0 ||
    !Number.isSafeInteger(discountPiastres) ||
    discountPiastres < 0 ||
    discountPiastres > subtotalPiastres
  ) {
    throw new Error("invalid_discount");
  }
  return subtotalPiastres - discountPiastres;
}

export function receiptsInRange(receipts: Receipt[], start: Date, end: Date): Receipt[] {
  return receipts.filter((r) => isWithin(r.createdAtIso, start, end));
}

export function returnsInRange(returns: SaleReturn[], start: Date, end: Date): SaleReturn[] {
  return returns.filter((r) => isWithin(r.createdAtIso, start, end));
}

export function returnableQuantity(productId: string, receipts: Receipt[], returns: SaleReturn[]): number {
  const sold = receipts.reduce(
    (sum, receipt) => sum + receipt.lines.reduce((lineSum, line) => lineSum + (line.productId === productId ? line.qty : 0), 0),
    0,
  );
  const returned = returns.reduce(
    (sum, record) => sum + record.lines.reduce((lineSum, line) => lineSum + (line.productId === productId ? line.qty : 0), 0),
    0,
  );
  return Math.max(0, sold - returned);
}

export function returnableQuantityForReceipt(
  receiptId: string,
  productId: string,
  receipts: Receipt[],
  returns: SaleReturn[],
): number {
  const receipt = receipts.find((item) => item.id === receiptId);
  if (!receipt) return 0;
  const sold = receipt.lines.reduce(
    (sum, line) => sum + (line.productId === productId ? line.qty : 0),
    0,
  );
  const returnedForReceipt = returns
    .filter((record) => record.receiptId === receiptId)
    .reduce(
      (sum, record) => sum + record.lines.reduce(
        (lineSum, line) => lineSum + (line.productId === productId ? line.qty : 0),
        0,
      ),
      0,
    );
  return Math.min(Math.max(0, sold - returnedForReceipt), returnableQuantity(productId, receipts, returns));
}

export function discountForReturnedQuantity(
  receipt: Receipt,
  productId: string,
  alreadyReturnedQty: number,
  returningQty: number,
): number {
  if (!Number.isSafeInteger(alreadyReturnedQty) || alreadyReturnedQty < 0 ||
      !Number.isSafeInteger(returningQty) || returningQty < 0) {
    throw new Error("invalid_return_qty");
  }
  const lineIndex = receipt.lines.findIndex((line) => line.productId === productId);
  if (lineIndex < 0) throw new Error("product_not_in_source_receipt");

  const lineTotals = receipt.lines.map((line) => line.pricePiastres * line.qty);
  const subtotal = lineTotals.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(subtotal)) throw new Error("invalid_receipt_total");
  const discount = receipt.discountPiastres ?? Math.max(0, subtotal - receipt.totalPiastres);
  if (!Number.isSafeInteger(discount) || discount < 0 || discount > subtotal) {
    throw new Error("invalid_discount");
  }
  const line = receipt.lines[lineIndex];
  if (!line) throw new Error("product_not_in_source_receipt");
  if (!Number.isSafeInteger(alreadyReturnedQty + returningQty) ||
      alreadyReturnedQty + returningQty > line.qty) {
    throw new Error("return_qty_exceeded");
  }
  if (line.qty <= 0) throw new Error("return_qty_exceeded");
  if (discount === 0 || subtotal === 0 || returningQty === 0) return 0;

  const discountBigInt = BigInt(discount);
  const subtotalBigInt = BigInt(subtotal);
  const shares = lineTotals.map((lineTotal, index) => {
    const numerator = discountBigInt * BigInt(lineTotal);
    return {
      index,
      share: numerator / subtotalBigInt,
      remainder: numerator % subtotalBigInt,
    };
  });
  let undistributed = discountBigInt - shares.reduce((sum, share) => sum + share.share, 0n);
  const rankedShares = [...shares].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const share of rankedShares) {
    if (undistributed === 0n) break;
    share.share += 1n;
    undistributed -= 1n;
  }

  const lineShare = shares[lineIndex];
  if (!lineShare) throw new Error("invalid_discount");
  const lineDiscount = Number(lineShare.share);
  const discountPerUnit = Math.floor(lineDiscount / line.qty);
  const extraDiscountedUnits = lineDiscount % line.qty;
  const discountForPrefix = (qty: number) => discountPerUnit * qty + Math.min(qty, extraDiscountedUnits);
  return discountForPrefix(alreadyReturnedQty + returningQty) - discountForPrefix(alreadyReturnedQty);
}

export function returnsTotal(returns: SaleReturn[]): number {
  return returns.reduce(
    (sum, record) => sum + (record.voidedAtIso ? 0 : record.totalPiastres),
    0,
  );
}

export interface RecentShopInvoice {
  id: string;
  kind: "sale" | "return";
  number: number;
  totalPiastres: number;
  paymentMethod: PaymentMethod;
  createdAtIso: string;
  lineCount: number;
  pieces: number;
}

/** Latest sale and return documents together for the shop dashboard. */
export function recentShopInvoices(
  receipts: Receipt[],
  returns: SaleReturn[],
  limit = 5,
): RecentShopInvoice[] {
  return [
    ...receipts.map((receipt): RecentShopInvoice => ({
      id: receipt.id,
      kind: "sale",
      number: receipt.number,
      totalPiastres: receipt.totalPiastres,
      paymentMethod: receipt.paymentMethod,
      createdAtIso: receipt.createdAtIso,
      lineCount: receipt.lines.length,
      pieces: receipt.lines.reduce((sum, line) => sum + line.qty, 0),
    })),
    ...returns.filter((record) => !record.voidedAtIso).map((record): RecentShopInvoice => ({
      id: record.id,
      kind: "return",
      number: record.number,
      totalPiastres: record.totalPiastres,
      paymentMethod: record.paymentMethod,
      createdAtIso: record.createdAtIso,
      lineCount: record.lines.length,
      pieces: record.lines.reduce((sum, line) => sum + line.qty, 0),
    })),
  ]
    .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso) || b.number - a.number)
    .slice(0, Math.max(0, limit));
}

export function salesTotal(receipts: Receipt[], returns: SaleReturn[] = []): number {
  return receipts.reduce((sum, r) => sum + r.totalPiastres, 0) - returnsTotal(returns);
}

/** The part of supplier invoices actually paid; unpaid balances remain separate liabilities. */
export function supplierPaymentsTotal(invoices: SupplierInvoice[]): number {
  return invoices.reduce((sum, invoice) => sum + invoice.paidPiastres, 0);
}

export interface SalesProfit {
  profitPiastres: number;
  uncostedLineCount: number;
  estimatedLegacyLineCount: number;
}

/**
 * Gross profit from sale-time cost snapshots; legacy receipts fall back to the
 * product's current cost and are explicitly counted as estimates.
 */
export function salesProfit(receipts: Receipt[], products: Product[], returns: SaleReturn[] = []): SalesProfit {
  const costByProduct = new Map(products.map((product) => [product.id, product.costPiastres]));
  let profitPiastres = 0;
  let uncostedLineCount = 0;
  let estimatedLegacyLineCount = 0;

  for (const receipt of receipts) {
    profitPiastres -= receipt.discountPiastres ?? 0;
    for (const line of receipt.lines) {
      const legacy = line.costPiastres === undefined;
      const cost = legacy ? costByProduct.get(line.productId) : line.costPiastres;
      if (cost === undefined || cost <= 0) {
        uncostedLineCount += 1;
        continue;
      }
      if (legacy) estimatedLegacyLineCount += 1;
      profitPiastres += (line.pricePiastres - cost) * line.qty;
    }
  }

  for (const record of returns) {
    if (record.voidedAtIso) continue;
    for (const line of record.lines) {
      if (line.costPiastres === undefined) {
        uncostedLineCount += 1;
        continue;
      }
      if (line.costPiastres <= 0) {
        uncostedLineCount += 1;
        continue;
      }
      profitPiastres -= (line.pricePiastres - line.costPiastres) * line.qty - (line.discountPiastres ?? 0);
    }
  }

  return { profitPiastres, uncostedLineCount, estimatedLegacyLineCount };
}

export function receiptsByMethod(receipts: Receipt[], method: PaymentMethod): Receipt[] {
  return receipts.filter((r) => r.paymentMethod === method);
}

export function soldCount(receipts: Receipt[]): number {
  return receipts.reduce((sum, r) => sum + r.lines.reduce((s, l) => s + l.qty, 0), 0);
}

/** Average receipt value (0 when empty — callers guard the display). */
export function averageReceipt(receipts: Receipt[], returns: SaleReturn[] = []): number {
  return receipts.length === 0 ? 0 : Math.round(salesTotal(receipts, returns) / receipts.length);
}

export interface SoldItem {
  productId: string;
  name: string;
  barcode: string;
  qty: number;
  revenuePiastres: number;
  receiptsCount: number;
}

/** Aggregated sold items across receipts — qty desc, then revenue desc. */
export function soldItems(receipts: Receipt[], returns: SaleReturn[] = []): SoldItem[] {
  const byId = new Map<string, SoldItem & { receiptIds: Set<string> }>();
  for (const r of receipts) {
    for (const l of r.lines) {
      let row = byId.get(l.productId);
      if (!row) {
        row = {
          productId: l.productId,
          name: l.name,
          barcode: l.barcode,
          qty: 0,
          revenuePiastres: 0,
          receiptsCount: 0,
          receiptIds: new Set(),
        };
        byId.set(l.productId, row);
      }
      row.qty += l.qty;
      row.revenuePiastres +=
        l.pricePiastres * l.qty - discountForReturnedQuantity(r, l.productId, 0, l.qty);
      row.receiptIds.add(r.id);
    }
  }
  for (const record of returns) {
    if (record.voidedAtIso) continue;
    for (const line of record.lines) {
      let row = byId.get(line.productId);
      if (!row) {
        row = {
          productId: line.productId,
          name: line.name,
          barcode: line.barcode,
          qty: 0,
          revenuePiastres: 0,
          receiptsCount: 0,
          receiptIds: new Set(),
        };
        byId.set(line.productId, row);
      }
      row.qty -= line.qty;
      row.revenuePiastres -= line.pricePiastres * line.qty - (line.discountPiastres ?? 0);
    }
  }
  return [...byId.values()]
    .map(({ receiptIds, ...row }) => ({ ...row, receiptsCount: receiptIds.size }))
    .filter((row) => row.qty !== 0 || row.revenuePiastres !== 0)
    .sort((a, b) => b.qty - a.qty || b.revenuePiastres - a.revenuePiastres);
}

/** Local calendar-day window containing `now` → receipts of today. */
export function todayRange(now: Date = new Date()): { start: Date; end: Date } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return { start, end };
}

export interface DailyDrawerSummary {
  cashSalesPiastres: number;
  cashReturnsPiastres: number;
  supplierPaymentsPiastres: number;
  drawerPiastres: number;
}

/**
 * الدرج اليومي: starts at zero every local day, fills with today's CASH sales
 * minus today's non-voided CASH returns, then deducts supplier payments paid today.
 * Supplier payments reduce the drawer only — never the sales report total.
 */
export function dailyDrawer(
  receipts: Receipt[],
  returns: SaleReturn[],
  supplierPayments: SupplierPayment[],
  now: Date = new Date(),
): DailyDrawerSummary {
  const { start, end } = todayRange(now);
  const cashSalesPiastres = receipts
    .filter((receipt) => receipt.paymentMethod === "cash" && isWithin(receipt.createdAtIso, start, end))
    .reduce((sum, receipt) => sum + receipt.totalPiastres, 0);
  const cashReturnsPiastres = returns
    .filter((record) => !record.voidedAtIso && record.paymentMethod === "cash" && isWithin(record.createdAtIso, start, end))
    .reduce((sum, record) => sum + record.totalPiastres, 0);
  const supplierPaymentsPiastres = supplierPayments
    .filter((payment) => isWithin(payment.createdAtIso, start, end))
    .reduce((sum, payment) => sum + payment.amountPiastres, 0);
  return {
    cashSalesPiastres,
    cashReturnsPiastres,
    supplierPaymentsPiastres,
    drawerPiastres: cashSalesPiastres - cashReturnsPiastres - supplierPaymentsPiastres,
  };
}

/** Total unpaid balance for a supplier's invoices. */
export function supplierOutstanding(invoices: SupplierInvoice[]): number {
  return invoices.reduce((sum, invoice) => sum + invoice.remainingPiastres, 0);
}
