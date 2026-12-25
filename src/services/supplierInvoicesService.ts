import type {
  Product,
  Supplier,
  SupplierInvoice,
  SupplierInvoiceLine,
  SupplierPayment,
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
