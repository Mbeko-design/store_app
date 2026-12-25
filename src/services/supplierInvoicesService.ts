import { stockOnHand } from "../shop/stock";
import type {
  Product,
  Supplier,
  SupplierInvoice,
  SupplierInvoiceLine,
  SupplierPayment,
  SupplierReturn,
  StockMove,
} from "../shop/types";
import { COUPON_CODE_PREFIX } from "../shop/coupons";
import { createInternalBarcode, isValidBarcode, normalizeBarcode } from "../validation/shop";
import { db } from "./db";
import { newId } from "../utils/labels";

export interface SupplierInvoiceLineInput {
  productId?: string;
  barcode?: string;
  name?: string;
  pricePiastres?: number;
  qty: number;
  unitCostPiastres: number;
}

export interface SaveSupplierInvoiceInput {
  supplierId?: string;
  supplierName?: string;
  reference?: string;
  dueDateIso?: string;
  lines: SupplierInvoiceLineInput[];
  paidPiastres: number;
}

async function createInvoiceProduct(
  line: SupplierInvoiceLineInput,
  barcode: string,
  supplierId: string,
): Promise<Product> {
  const name = line.name?.trim() ?? "";
  if (!name || name.length > 60) throw new Error("invalid_product_name");
  const pricePiastres = line.pricePiastres;
  if (typeof pricePiastres !== "number" || !Number.isSafeInteger(pricePiastres) || pricePiastres <= 0) {
    throw new Error("invalid_product_price");
  }
  if (line.unitCostPiastres > pricePiastres) throw new Error("cost_exceeds_price");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = newId();
    const productBarcode = barcode || createInternalBarcode(id);
    const duplicate = await db.products.where("barcode").equals(productBarcode).first();
    if (duplicate) {
      if (barcode) throw new Error("duplicate_barcode");
      continue;
    }

    const product: Product = {
      id,
      barcode: productBarcode,
      name,
      pricePiastres,
      costPiastres: line.unitCostPiastres,
      supplierId,
      createdAtIso: new Date().toISOString(),
    };
    await db.products.add(product);
    return product;
  }

  throw new Error("barcode_generation_failed");
}

export async function saveSupplierInvoice(input: SaveSupplierInvoiceInput): Promise<SupplierInvoice> {
  const nameInput = input.supplierName?.trim();
  if (!input.supplierId && (!nameInput || nameInput.length > 80)) throw new Error("invalid_supplier");
  if (!input.lines.length) throw new Error("empty_invoice");
  if (!Number.isSafeInteger(input.paidPiastres) || input.paidPiastres < 0) throw new Error("invalid_paid");
  if (input.dueDateIso !== undefined && Number.isNaN(Date.parse(input.dueDateIso))) {
    throw new Error("invalid_due_date");
  }

  return db.transaction(
    "rw",
    [db.products, db.stockMoves, db.supplierInvoices, db.supplierPayments, db.suppliers, db.settings],
    async () => {
      let supplier: Supplier | undefined;
      if (input.supplierId) {
        supplier = await db.suppliers.get(input.supplierId);
        if (!supplier) throw new Error("supplier_not_found");
      } else {
        const trimmedName = nameInput ?? "";
        if (trimmedName.length > 80) throw new Error("invalid_supplier");
        const all = await db.suppliers.toArray();
        const key = trimmedName.toLocaleLowerCase("ar");
        supplier = all.find((item) => item.name.toLocaleLowerCase("ar") === key);
        if (!supplier) {
          supplier = {
            id: newId(),
            name: trimmedName,
            createdAtIso: new Date().toISOString(),
          };
          await db.suppliers.put(supplier);
        }
      }
      const supplierName = supplier.name;

      const invoiceLines: SupplierInvoiceLine[] = [];
      let totalPiastres = 0;

      for (const line of input.lines) {
        if (!Number.isSafeInteger(line.qty) || line.qty < 1) throw new Error("invalid_qty");
        if (!Number.isSafeInteger(line.unitCostPiastres) || line.unitCostPiastres < 0) throw new Error("invalid_cost");
        const barcode = normalizeBarcode(line.barcode ?? "");
        if (barcode && (!isValidBarcode(barcode) || barcode.startsWith(COUPON_CODE_PREFIX))) {
          throw new Error("invalid_barcode");
        }

        let product: Product | undefined;
        if (line.productId) {
          product = await db.products.get(line.productId);
          if (!product) throw new Error("product_missing");
        } else if (barcode) {
          product = await db.products.where("barcode").equals(barcode).first();
        }
        if (product?.archivedAtIso) throw new Error("product_archived");
        if (product) {
          if (line.unitCostPiastres > product.pricePiastres) throw new Error("cost_exceeds_price");
        } else {
          product = await createInvoiceProduct(line, barcode, supplier.id);
        }

        const lineTotalPiastres = line.unitCostPiastres * line.qty;
        if (!Number.isSafeInteger(lineTotalPiastres)) throw new Error("invalid_total");
        totalPiastres += lineTotalPiastres;
        invoiceLines.push({
          productId: product.id,
          name: product.name,
          barcode: product.barcode,
          qty: line.qty,
          unitCostPiastres: line.unitCostPiastres,
          lineTotalPiastres,
        });
        const nextSupplierId = product.supplierId ?? supplier.id;
        if (product.costPiastres !== line.unitCostPiastres || product.supplierId !== nextSupplierId) {
          await db.products.put({ ...product, costPiastres: line.unitCostPiastres, supplierId: nextSupplierId });
        }
      }

      if (!Number.isSafeInteger(totalPiastres) || totalPiastres < 1) throw new Error("invalid_total");
      if (input.paidPiastres > totalPiastres) throw new Error("paid_exceeds_total");

      const seqRow = await db.settings.get("supplierInvoiceSeq");
      const number = (seqRow ? Number(seqRow.value) || 0 : 0) + 1;
      const nowIso = new Date().toISOString();
      const dueDateIso = input.dueDateIso?.trim() || undefined;
      const invoice: SupplierInvoice = {
        id: newId(),
        number,
        supplierId: supplier.id,
        supplierName,
        ...(input.reference?.trim() ? { reference: input.reference.trim() } : {}),
        ...(dueDateIso ? { dueDateIso } : {}),
        lines: invoiceLines,
        totalPiastres,
        paidPiastres: input.paidPiastres,
        remainingPiastres: totalPiastres - input.paidPiastres,
        createdAtIso: nowIso,
      };

      await db.supplierInvoices.put(invoice);
      if (input.paidPiastres > 0) {
        const payment: SupplierPayment = {
          id: newId(),
          supplierId: supplier.id,
          invoiceId: invoice.id,
          amountPiastres: input.paidPiastres,
          note: `دفعة عند تسجيل الفاتورة #${number}`,
          createdAtIso: nowIso,
        };
        await db.supplierPayments.put(payment);
      }
      const moves: StockMove[] = invoiceLines.map((line) => ({
        id: newId(),
        productId: line.productId,
        type: "in",
        qty: line.qty,
        refSupplierInvoiceId: invoice.id,
        supplierName,
        note: `فاتورة مورد رقم ${number}`,
        createdAtIso: nowIso,
      }));
      await db.stockMoves.bulkPut(moves);
      await db.settings.put({ key: "supplierInvoiceSeq", value: String(number) });
      return invoice;
    },
  );
}

export async function listSupplierInvoices(): Promise<SupplierInvoice[]> {
  const invoices = await db.supplierInvoices.toArray();
  return invoices.sort((a, b) =>
    b.createdAtIso.localeCompare(a.createdAtIso) || b.number - a.number,
  );
}

export async function listSupplierReturns(): Promise<SupplierReturn[]> {
  const returns = await db.supplierReturns.toArray();
  return returns.sort((a, b) =>
    b.createdAtIso.localeCompare(a.createdAtIso) || b.number - a.number,
  );
}

export interface SupplierReturnLineInput {
  productId: string;
  unitCostPiastres: number;
  qty: number;
}

export interface SaveSupplierReturnInput {
  invoiceId: string;
  lines: SupplierReturnLineInput[];
  note?: string;
}

export interface SaveSupplierReturnResult {
  returnRecord: SupplierReturn;
  invoice: SupplierInvoice;
}

/**
 * Return goods from a supplier invoice back to the supplier:
 * - stock decreases (signed negative adjustment),
 * - capital (stock cost) therefore decreases automatically,
 * - the supplier payable drops by the return value; any excess over the unpaid
 *   balance turns remainingPiastres negative (a credit owed to us by the supplier).
 * Does not touch the daily cash drawer or supplier payment records.
 */
export async function saveSupplierReturn(input: SaveSupplierReturnInput): Promise<SaveSupplierReturnResult> {
  if (!input.invoiceId) throw new Error("invoice_not_found");
  if (!input.lines.length) throw new Error("empty_return");
  const note = input.note?.trim();
  if (note && note.length > 200) throw new Error("invalid_note");

  return db.transaction(
    "rw",
    [db.supplierInvoices, db.supplierReturns, db.stockMoves, db.settings],
    async () => {
      const invoice = await db.supplierInvoices.get(input.invoiceId);
      if (!invoice) throw new Error("invoice_not_found");

      const requested = new Map<string, SupplierReturnLineInput>();
      for (const line of input.lines) {
        if (!line.productId) throw new Error("product_not_in_invoice");
        if (!Number.isSafeInteger(line.unitCostPiastres) || line.unitCostPiastres < 0) throw new Error("invalid_cost");
        if (!Number.isSafeInteger(line.qty) || line.qty < 1) throw new Error("invalid_qty");
        const key = `${line.productId}::${line.unitCostPiastres}`;
        const existing = requested.get(key);
        requested.set(key, {
          productId: line.productId,
          unitCostPiastres: line.unitCostPiastres,
          qty: (existing?.qty ?? 0) + line.qty,
        });
      }

      const purchased = new Map<string, { qty: number; line: SupplierInvoiceLine }>();
      for (const line of invoice.lines) {
        const key = `${line.productId}::${line.unitCostPiastres}`;
        const existing = purchased.get(key);
        if (existing) existing.qty += line.qty;
        else purchased.set(key, { qty: line.qty, line });
      }

      const invoiceReturns = await db.supplierReturns.where("invoiceId").equals(invoice.id).toArray();
      const alreadyReturned = new Map<string, number>();
      for (const record of invoiceReturns) {
        for (const line of record.lines) {
          const key = `${line.productId}::${line.unitCostPiastres}`;
          alreadyReturned.set(key, (alreadyReturned.get(key) ?? 0) + line.qty);
        }
      }

      const returnLines: SupplierInvoiceLine[] = [];
      let totalPiastres = 0;
      const qtyByProduct = new Map<string, number>();
      for (const [key, line] of requested) {
        const purchasedLine = purchased.get(key);
        if (!purchasedLine) throw new Error("product_not_in_invoice");
        if ((alreadyReturned.get(key) ?? 0) + line.qty > purchasedLine.qty) {
          throw new Error("return_qty_exceeded");
        }
        const lineTotalPiastres = line.unitCostPiastres * line.qty;
        if (!Number.isSafeInteger(lineTotalPiastres)) throw new Error("invalid_total");
        totalPiastres += lineTotalPiastres;
        if (!Number.isSafeInteger(totalPiastres)) throw new Error("invalid_total");
        returnLines.push({
          productId: line.productId,
          name: purchasedLine.line.name,
          barcode: purchasedLine.line.barcode,
          qty: line.qty,
          unitCostPiastres: line.unitCostPiastres,
          lineTotalPiastres,
        });
        qtyByProduct.set(line.productId, (qtyByProduct.get(line.productId) ?? 0) + line.qty);
      }
      if (totalPiastres < 1) throw new Error("invalid_total");

      const priorReturned = invoice.returnedPiastres ?? 0;
      if (priorReturned + totalPiastres > invoice.totalPiastres) throw new Error("return_qty_exceeded");

      for (const [productId, qty] of qtyByProduct) {
        const moves = await db.stockMoves.where("productId").equals(productId).toArray();
        if (stockOnHand(moves, productId) < qty) throw new Error("insufficient_stock");
      }

      const seqRow = await db.settings.get("supplierReturnSeq");
      const number = (seqRow ? Number(seqRow.value) || 0 : 0) + 1;
      const nowIso = new Date().toISOString();
      const returnRecord: SupplierReturn = {
        id: newId(),
        number,
        invoiceId: invoice.id,
        ...(invoice.supplierId ? { supplierId: invoice.supplierId } : {}),
        supplierName: invoice.supplierName,
        lines: returnLines,
        totalPiastres,
        ...(note ? { note } : {}),
        createdAtIso: nowIso,
      };

      const returnedPiastres = priorReturned + totalPiastres;
      const updatedInvoice: SupplierInvoice = {
        ...invoice,
        returnedPiastres,
        remainingPiastres: invoice.totalPiastres - invoice.paidPiastres - returnedPiastres,
      };
      await db.supplierReturns.put(returnRecord);
      await db.supplierInvoices.put(updatedInvoice);

      const moves: StockMove[] = returnLines.map((line) => ({
        id: newId(),
        productId: line.productId,
        type: "adjust",
        qty: -line.qty,
        refSupplierInvoiceId: invoice.id,
        refSupplierReturnId: returnRecord.id,
        supplierName: invoice.supplierName,
        note: `مرتجع فاتورة مورد رقم ${invoice.number}`,
        createdAtIso: nowIso,
      }));
      await db.stockMoves.bulkPut(moves);
      await db.settings.put({ key: "supplierReturnSeq", value: String(number) });

      return { returnRecord, invoice: updatedInvoice };
    },
  );
}
