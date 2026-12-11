import {
  cartStockConflict,
  cartTotal,
  couponDiscountPiastres,
  totalAfterDiscount,
  PAYMENT_METHODS,
  type CartLine,
  type DiscountCoupon,
  type PaymentMethod,
  type Product,
  type Receipt,
  type StockMove,
} from "../shop";
import { stockOnHand } from "../shop/stock";
import { normalizeOptionalNote } from "../validation/shop";
import { newId } from "../utils/labels";
import { db } from "./db";
import { syncReceiptCashMove } from "./shopCashService";

/** Receipts service — saving a sale (scan→cart→commit) with stock enforcement. */

export interface SaveReceiptInput {
  lines: CartLine[];
  paymentMethod: PaymentMethod;
  cashAccountId?: string;
  discountPiastres?: number;
  couponId?: string;
  note?: string;
}

export interface UpdateReceiptInput {
  receiptId: string;
  lines: Array<{ productId: string; qty: number; pricePiastres: number }>;
  paymentMethod: PaymentMethod;
  cashAccountId?: string;
  note?: string;
}

const SEQ_KEY = "receiptSeq";

/**
 * Save a receipt + its "sale" stock moves atomically.
 * Stock is re-checked INSIDE the transaction (UI checks are UX only).
 * Sequential receipt numbers come from settings.receiptSeq.
 */
export async function saveReceipt(input: SaveReceiptInput): Promise<Receipt> {
  if (input.lines.length === 0) throw new Error("empty_receipt");
  const note = normalizeOptionalNote(input.note);

  return db.transaction(
    "rw",
    [db.products, db.receipts, db.stockMoves, db.settings, db.discountCoupons, db.shopCashAccounts, db.shopCashMoves],
    async () => {
    if (!PAYMENT_METHODS.includes(input.paymentMethod)) throw new Error("invalid_payment_method");
    if (input.discountPiastres !== undefined &&
        (!Number.isSafeInteger(input.discountPiastres) || input.discountPiastres < 0)) {
      throw new Error("invalid_discount");
    }
    if (input.couponId && (input.discountPiastres ?? 0) > 0) throw new Error("coupon_manual_discount_conflict");
    // Snapshot stock for the referenced products, then re-validate the cart.
    const productIds = [...new Set(input.lines.map((l) => l.productId))];
    const stocks = new Map<string, number>();
    const products = new Map<string, Product>();
    for (const id of productIds) {
      const product = await db.products.get(id);
      if (!product) throw new Error("product_missing");
      if (product.archivedAtIso) throw new Error("product_archived");
      const moves = await db.stockMoves.where("productId").equals(id).toArray();
      stocks.set(id, stockOnHand(moves, id));
      products.set(id, product);
    }
    const conflict = cartStockConflict(input.lines, (id) => stocks.get(id) ?? 0);
    if (conflict) throw new Error("insufficient_stock");

    const seqRow = await db.settings.get(SEQ_KEY);
    const number = (seqRow ? Number(seqRow.value) || 0 : 0) + 1;
    const nowIso = new Date().toISOString();
    const subtotalPiastres = cartTotal(input.lines);
    let coupon: DiscountCoupon | undefined;
    if (input.couponId) {
      coupon = await db.discountCoupons.get(input.couponId);
      if (!coupon || coupon.status !== "available") throw new Error("coupon_not_available");
    }
    const discountPiastres = coupon
      ? couponDiscountPiastres(coupon, subtotalPiastres)
      : input.discountPiastres ?? 0;
    if (!Number.isSafeInteger(discountPiastres) || discountPiastres < 0) throw new Error("invalid_discount");
    if (discountPiastres > subtotalPiastres) {
      throw new Error(coupon ? "coupon_discount_exceeds_subtotal" : "invalid_discount");
    }
    const totalPiastres = totalAfterDiscount(subtotalPiastres, discountPiastres);
    const receipt: Receipt = {
      id: newId(),
      number,
      lines: input.lines.map((line) => {
        const costPiastres = products.get(line.productId)?.costPiastres;
        return { ...line, ...(costPiastres !== undefined ? { costPiastres } : {}) };
      }), // snapshot lines (including current wholesale cost)
      ...(discountPiastres > 0
        ? {
            subtotalPiastres,
            discountPiastres,
          }
        : {}),
      ...(coupon
        ? {
            couponId: coupon.id,
            couponCode: coupon.code,
            couponStore: coupon.store,
          }
        : {}),
      totalPiastres,
      paymentMethod: input.paymentMethod,
      ...(input.cashAccountId ? { cashAccountId: input.cashAccountId } : {}),
      ...(note ? { note } : {}),
      createdAtIso: nowIso,
    };
    const moves: StockMove[] = input.lines.map((l) => ({
      id: newId(),
      productId: l.productId,
      type: "sale" as const,
      qty: l.qty,
      refReceiptId: receipt.id,
      createdAtIso: nowIso,
    }));

    await db.receipts.put(receipt);
    await syncReceiptCashMove(receipt);
    await db.stockMoves.bulkPut(moves);
    if (coupon) {
      await db.discountCoupons.put({
        ...coupon,
        status: "redeemed",
        redeemedAtIso: nowIso,
        redeemedReceiptId: receipt.id,
      });
    }
    await db.settings.put({ key: SEQ_KEY, value: String(number) });
    return receipt;
    },
  );
}

export async function updateReceipt(input: UpdateReceiptInput): Promise<Receipt> {
  if (!input.receiptId) throw new Error("receipt_not_found");
  if (input.lines.length === 0) throw new Error("empty_receipt");
  if (!PAYMENT_METHODS.includes(input.paymentMethod)) throw new Error("invalid_payment_method");
  const note = normalizeOptionalNote(input.note);
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (!line.productId || seen.has(line.productId) ||
        !Number.isSafeInteger(line.qty) || line.qty < 1 ||
        !Number.isSafeInteger(line.pricePiastres) || line.pricePiastres <= 0 ||
        !Number.isSafeInteger(line.qty * line.pricePiastres)) {
      throw new Error("invalid_receipt_lines");
    }
    seen.add(line.productId);
  }

  return db.transaction(
    "rw",
    [db.products, db.receipts, db.returns, db.stockMoves, db.settings, db.shopCashAccounts, db.shopCashMoves],
    async () => {
    const receipt = await db.receipts.get(input.receiptId);
    if (!receipt) throw new Error("receipt_not_found");
    const linkedReturns = await db.returns.where("receiptId").equals(receipt.id).toArray();
    const returnedQtyByProduct = new Map<string, number>();
    for (const record of linkedReturns) {
      for (const line of record.lines) {
        returnedQtyByProduct.set(line.productId, (returnedQtyByProduct.get(line.productId) ?? 0) + line.qty);
      }
    }
    const newQtyByProduct = new Map(input.lines.map((line) => [line.productId, line.qty]));
    for (const [productId, returnedQty] of returnedQtyByProduct) {
      if ((newQtyByProduct.get(productId) ?? 0) < returnedQty) {
        throw new Error("receipt_below_returned_qty");
      }
    }

    const originalQtyByProduct = new Map<string, number>();
    for (const line of receipt.lines) {
      originalQtyByProduct.set(line.productId, (originalQtyByProduct.get(line.productId) ?? 0) + line.qty);
    }
    const productIds = new Set([...originalQtyByProduct.keys(), ...newQtyByProduct.keys()]);
    const products = new Map<string, Product>();
    for (const productId of productIds) {
      const product = await db.products.get(productId);
      if (!product) throw new Error("product_missing");
      if (!originalQtyByProduct.has(productId) && product.archivedAtIso) throw new Error("product_archived");
      const moves = await db.stockMoves.where("productId").equals(productId).toArray();
      const stockAfterEdit = stockOnHand(moves, productId) +
        (originalQtyByProduct.get(productId) ?? 0) - (newQtyByProduct.get(productId) ?? 0);
      if (stockAfterEdit < 0) throw new Error("insufficient_stock");
      products.set(productId, product);
    }

    const lines = input.lines.map((line) => {
      const originalLine = receipt.lines.find((item) => item.productId === line.productId);
      const product = products.get(line.productId);
      if (!product) throw new Error("product_missing");
      const costPiastres = originalLine ? originalLine.costPiastres : product.costPiastres;
      return {
        productId: line.productId,
        barcode: originalLine?.barcode ?? product.barcode,
        name: originalLine?.name ?? product.name,
        pricePiastres: line.pricePiastres,
        qty: line.qty,
        ...(costPiastres !== undefined ? { costPiastres } : {}),
      };
    });
    const subtotalPiastres = lines.reduce((sum, line) => sum + line.pricePiastres * line.qty, 0);
    if (!Number.isSafeInteger(subtotalPiastres)) throw new Error("invalid_receipt_lines");
    const originalSubtotalPiastres = receipt.subtotalPiastres ??
      receipt.lines.reduce((sum, line) => sum + line.pricePiastres * line.qty, 0);
    const discountPiastres = receipt.discountPiastres ??
      Math.max(0, originalSubtotalPiastres - receipt.totalPiastres);
    if (!Number.isSafeInteger(discountPiastres) || discountPiastres < 0 || discountPiastres > subtotalPiastres) {
      throw new Error("receipt_discount_exceeds_total");
    }
    const nowIso = new Date().toISOString();
    const updated: Receipt = {
      ...receipt,
      lines,
      paymentMethod: input.paymentMethod,
      ...(input.cashAccountId ? { cashAccountId: input.cashAccountId } : { cashAccountId: undefined }),
      ...(note ? { note } : { note: undefined }),
      updatedAtIso: nowIso,
      subtotalPiastres: discountPiastres > 0 ? subtotalPiastres : undefined,
      discountPiastres: discountPiastres > 0 ? discountPiastres : undefined,
      totalPiastres: subtotalPiastres - discountPiastres,
    };

    const existingMoves = await db.stockMoves
      .where("refReceiptId")
      .equals(receipt.id)
      .filter((move) => move.type === "sale")
      .toArray();
    const movesByProduct = new Map<string, StockMove>();
    for (const move of existingMoves) {
      if (!movesByProduct.has(move.productId)) movesByProduct.set(move.productId, move);
    }
    const retainedMoveIds = new Set<string>();
    const nextMoves: StockMove[] = lines.map((line) => {
      const existing = movesByProduct.get(line.productId);
      if (existing) retainedMoveIds.add(existing.id);
      return {
        id: existing?.id ?? newId(),
        productId: line.productId,
        type: "sale",
        qty: line.qty,
        refReceiptId: receipt.id,
        createdAtIso: existing?.createdAtIso ?? nowIso,
      };
    });
    const removedMoveIds = existingMoves
      .filter((move) => !retainedMoveIds.has(move.id))
      .map((move) => move.id);

    await db.receipts.put(updated);
    await syncReceiptCashMove(updated);
    if (removedMoveIds.length) await db.stockMoves.bulkDelete(removedMoveIds);
    await db.stockMoves.bulkPut(nextMoves);
    return updated;
    },
  );
}

/** All receipts, newest first (createdAt desc, number desc as tie-break). */
export async function listReceipts(): Promise<Receipt[]> {
  const receipts = await db.receipts.toArray();
  return receipts.sort((a, b) => {
    const t = b.createdAtIso.localeCompare(a.createdAtIso);
    return t !== 0 ? t : b.number - a.number;
  });
}

export async function getReceipt(id: string): Promise<Receipt | undefined> {
  return db.receipts.get(id);
}

/** All stock moves (the shop hooks compute stock via the pure shop module). */
export async function allStockMoves(): Promise<StockMove[]> {
  return db.stockMoves.toArray();
}
