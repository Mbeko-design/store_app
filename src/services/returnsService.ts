import type { PaymentMethod, ReturnLine, SaleReturn, StockMove } from "../shop/types";
import { discountForReturnedQuantity, returnableQuantityForReceipt } from "../shop/sales";
import { newId } from "../utils/labels";
import { db } from "./db";
import { normalizeOptionalNote } from "../validation/shop";

export interface SaveReturnInput {
  receiptId: string;
  lines: Array<{ productId: string; qty: number }>;
  paymentMethod: PaymentMethod;
  note?: string;
}

const SEQ_KEY = "returnSeq";

/** Save a return and its stock-in moves atomically. */
export async function saveReturn(input: SaveReturnInput): Promise<SaleReturn> {
  if (!input.receiptId) throw new Error("source_receipt_required");
  if (input.lines.length === 0) throw new Error("empty_return");
  if (input.paymentMethod !== "cash" && input.paymentMethod !== "vodafone") {
    throw new Error("invalid_payment_method");
  }
  const note = normalizeOptionalNote(input.note);
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (!line.productId || seen.has(line.productId)) throw new Error("invalid_return_lines");
    if (!Number.isSafeInteger(line.qty) || line.qty <= 0) throw new Error("invalid_return_qty");
    seen.add(line.productId);
  }

  return db.transaction("rw", db.products, db.receipts, db.returns, db.stockMoves, db.settings, async () => {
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
    await db.stockMoves.bulkPut(moves);
    await db.settings.put({ key: SEQ_KEY, value: String(number) });
    return record;
  });
}

export async function listReturns(): Promise<SaleReturn[]> {
  const returns = await db.returns.toArray();
  return returns.sort((a, b) => {
    const time = b.createdAtIso.localeCompare(a.createdAtIso);
    return time !== 0 ? time : b.number - a.number;
  });
}
