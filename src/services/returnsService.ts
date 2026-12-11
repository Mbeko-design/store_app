import { PAYMENT_METHODS, type PaymentMethod, type ReturnLine, type SaleReturn, type StockMove } from "../shop/types";
import { discountForReturnedQuantity, returnableQuantityForReceipt } from "../shop/sales";
import { newId } from "../utils/labels";
import { db } from "./db";
import { normalizeOptionalNote } from "../validation/shop";
import { recordReturnCashMove } from "./shopCashService";

export interface SaveReturnInput {
  receiptId: string;
  lines: Array<{ productId: string; qty: number }>;
  paymentMethod: PaymentMethod;
  cashAccountId?: string;
  note?: string;
}

const SEQ_KEY = "returnSeq";
const LEGACY_VOID_REASON = "خطأ/تكرار إدخال؛ استبعاد مالي مع الإبقاء على حركة المخزون";

/** Save a return and its stock-in moves atomically. */
export async function saveReturn(input: SaveReturnInput): Promise<SaleReturn> {
  if (!input.receiptId) throw new Error("source_receipt_required");
  if (input.lines.length === 0) throw new Error("empty_return");
  if (!PAYMENT_METHODS.includes(input.paymentMethod)) throw new Error("invalid_payment_method");
  const note = normalizeOptionalNote(input.note);
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (!line.productId || seen.has(line.productId)) throw new Error("invalid_return_lines");
    if (!Number.isSafeInteger(line.qty) || line.qty <= 0) throw new Error("invalid_return_qty");
    seen.add(line.productId);
  }

  return db.transaction(
    "rw",
    [db.products, db.receipts, db.returns, db.stockMoves, db.settings, db.shopCashAccounts, db.shopCashMoves],
    async () => {
    const [receipts, returns] = await Promise.all([db.receipts.toArray(), db.returns.toArray()]);
    const receipt = receipts.find((item) => item.id === input.receiptId);
    if (!receipt) throw new Error("source_receipt_missing");
    const returnedQtyByProduct = new Map<string, number>();
    for (const record of returns) {
      if (record.receiptId !== receipt.id) continue;
      for (const line of record.lines) {
        returnedQtyByProduct.set(line.productId, (returnedQtyByProduct.get(line.productId) ?? 0) + line.qty);
      }
    }
    const returnLines: ReturnLine[] = [];

    for (const requested of input.lines) {
      const sourceLine = receipt.lines.find((line) => line.productId === requested.productId);
      if (!sourceLine) throw new Error("product_not_in_source_receipt");
      if (requested.qty > returnableQuantityForReceipt(receipt.id, sourceLine.productId, receipts, returns)) {
        throw new Error("return_qty_exceeded");
      }
      const alreadyReturnedQty = returnedQtyByProduct.get(sourceLine.productId) ?? 0;
      const discountPiastres = discountForReturnedQuantity(
        receipt,
        sourceLine.productId,
        alreadyReturnedQty,
        requested.qty,
      );
      returnedQtyByProduct.set(sourceLine.productId, alreadyReturnedQty + requested.qty);
      returnLines.push({
        productId: sourceLine.productId,
        barcode: sourceLine.barcode,
        name: sourceLine.name,
        pricePiastres: sourceLine.pricePiastres,
        ...(sourceLine.costPiastres !== undefined ? { costPiastres: sourceLine.costPiastres } : {}),
        qty: requested.qty,
        ...(discountPiastres > 0 ? { discountPiastres } : {}),
      });
    }

    const seqRow = await db.settings.get(SEQ_KEY);
    const number = (seqRow ? Number(seqRow.value) || 0 : 0) + 1;
    const nowIso = new Date().toISOString();
    const totalPiastres = returnLines.reduce(
      (sum, line) => sum + line.pricePiastres * line.qty - (line.discountPiastres ?? 0),
      0,
    );
    if (!Number.isSafeInteger(totalPiastres) || totalPiastres < 0) throw new Error("invalid_return_total");
    const record: SaleReturn = {
      id: newId(),
      number,
      receiptId: receipt.id,
      lines: returnLines,
      totalPiastres,
      paymentMethod: input.paymentMethod,
      ...(input.cashAccountId ? { cashAccountId: input.cashAccountId } : {}),
      ...(note ? { note } : {}),
      createdAtIso: nowIso,
    };
    const moves: StockMove[] = returnLines.map((line) => ({
      id: newId(),
      productId: line.productId,
      type: "return",
      qty: line.qty,
      refReceiptId: receipt.id,
      refReturnId: record.id,
      createdAtIso: nowIso,
    }));

    await db.returns.put(record);
    await recordReturnCashMove(record);
    await db.stockMoves.bulkPut(moves);
    await db.settings.put({ key: SEQ_KEY, value: String(number) });
    return record;
    },
  );
}

export async function linkLegacyReturn(returnId: string, receiptId: string): Promise<SaleReturn> {
  if (!returnId || !receiptId) throw new Error("return_and_receipt_required");

  return db.transaction("rw", db.receipts, db.returns, db.stockMoves, async () => {
    const record = await db.returns.get(returnId);
    if (!record) throw new Error("return_not_found");
    if (record.receiptId) throw new Error("return_already_linked");
    if (record.voidedAtIso) throw new Error("return_already_voided");

    const [receipt, receipts, allReturns] = await Promise.all([
      db.receipts.get(receiptId),
      db.receipts.toArray(),
      db.returns.toArray(),
    ]);
    if (!receipt) throw new Error("source_receipt_missing");
    const otherReturns = allReturns.filter((item) => item.id !== record.id);
    const returnedQtyByProduct = new Map<string, number>();
    for (const other of otherReturns) {
      if (other.receiptId !== receipt.id) continue;
      for (const line of other.lines) {
        returnedQtyByProduct.set(line.productId, (returnedQtyByProduct.get(line.productId) ?? 0) + line.qty);
      }
    }

    const lines: ReturnLine[] = record.lines.map((line) => {
      const sourceLine = receipt.lines.find((item) => item.productId === line.productId);
      if (!sourceLine) throw new Error("product_not_in_source_receipt");
      if (line.qty > returnableQuantityForReceipt(receipt.id, line.productId, receipts, otherReturns)) {
        throw new Error("return_qty_exceeded");
      }
      const alreadyReturnedQty = returnedQtyByProduct.get(line.productId) ?? 0;
      const discountPiastres = discountForReturnedQuantity(
        receipt,
        line.productId,
        alreadyReturnedQty,
        line.qty,
      );
      returnedQtyByProduct.set(line.productId, alreadyReturnedQty + line.qty);
      return {
        productId: sourceLine.productId,
        barcode: sourceLine.barcode,
        name: sourceLine.name,
        pricePiastres: sourceLine.pricePiastres,
        ...(sourceLine.costPiastres !== undefined ? { costPiastres: sourceLine.costPiastres } : {}),
        qty: line.qty,
        ...(discountPiastres > 0 ? { discountPiastres } : {}),
      };
    });

    const totalPiastres = lines.reduce(
      (sum, line) => sum + line.pricePiastres * line.qty - (line.discountPiastres ?? 0),
      0,
    );
    if (!Number.isSafeInteger(totalPiastres)) throw new Error("invalid_return_total");
    if (totalPiastres !== record.totalPiastres) throw new Error("legacy_return_amount_mismatch");

    const linked: SaleReturn = { ...record, receiptId: receipt.id, lines, totalPiastres };
    await db.returns.put(linked);
    const moves = await db.stockMoves.where("refReturnId").equals(record.id).toArray();
    if (moves.length) {
      await db.stockMoves.bulkPut(moves.map((move) => ({ ...move, refReceiptId: receipt.id })));
    }
    return linked;
  });
}

export async function excludeLegacyReturnFromReports(returnId: string): Promise<SaleReturn> {
  if (!returnId) throw new Error("return_not_found");

  return db.transaction("rw", db.returns, async () => {
    const record = await db.returns.get(returnId);
    if (!record) throw new Error("return_not_found");
    if (record.receiptId) throw new Error("linked_return_cannot_be_excluded");
    if (record.voidedAtIso) throw new Error("return_already_voided");
    const excluded: SaleReturn = {
      ...record,
      voidedAtIso: new Date().toISOString(),
      voidReason: LEGACY_VOID_REASON,
    };
    await db.returns.put(excluded);
    return excluded;
  });
}

export async function listReturns(): Promise<SaleReturn[]> {
  const returns = await db.returns.toArray();
  return returns.sort((a, b) => {
    const time = b.createdAtIso.localeCompare(a.createdAtIso);
    return time !== 0 ? time : b.number - a.number;
  });
}
