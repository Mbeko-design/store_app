import Dexie, { type Table } from "dexie";
import type { Account, Operation } from "../accounting/types";
import type {
  Product,
  Receipt,
  SaleReturn,
  ShopAsset,
  ShopExpense,
  ShopFundContribution,
  StockMove,
  Supplier,
  SupplierInvoice,
  SupplierPayment,
  SupplierReturn,
  DiscountCoupon,
  ShopCashAccount,
  ShopCashMove,
  ShopDrawerMove,
} from "../shop/types";
import { newId } from "../utils/labels";

/**
 * Basata Tech (بساطه تك) persistence: IndexedDB via Dexie — LOCAL ONLY.
 * Note: the internal database name stays "cashy" (renaming would orphan existing data).
 * No backend, no sync: data lives in this browser/device (see README "Known limitations").
 */
export interface SettingsRow {
  key:
    | "previewData"
    | "receiptSeq"
    | "returnSeq"
    | "supplierInvoiceSeq"
    | "supplierReturnSeq"
    | "shopCashOpening"
    | "shopCashOpeningDate"
    | "shopCashStartedAt";
  value: string; // "1" | "0" | sequence number as string
}

export interface ProfileRow {
  id: "me";
  name: string;
  email: string;
}

class CashyDB extends Dexie {
  accounts!: Table<Account, string>;
  operations!: Table<Operation, string>;
  settings!: Table<SettingsRow, string>;
  profile!: Table<ProfileRow, string>;
  /** Shop management (separate domain — never touches accounts/operations). */
  products!: Table<Product, string>;
  receipts!: Table<Receipt, string>;
  returns!: Table<SaleReturn, string>;
  stockMoves!: Table<StockMove, string>;
  shopAssets!: Table<ShopAsset, string>;
  supplierInvoices!: Table<SupplierInvoice, string>;
  shopExpenses!: Table<ShopExpense, string>;
  fundContributions!: Table<ShopFundContribution, string>;
  discountCoupons!: Table<DiscountCoupon, string>;
  shopCashAccounts!: Table<ShopCashAccount, string>;
  shopCashMoves!: Table<ShopCashMove, string>;
  shopDrawerMoves!: Table<ShopDrawerMove, string>;
  suppliers!: Table<Supplier, string>;
  supplierPayments!: Table<SupplierPayment, string>;
  supplierReturns!: Table<SupplierReturn, string>;

  constructor() {
    super("cashy");
    this.version(1).stores({
      accounts: "id, phone, createdAtIso, archivedAtIso",
      operations: "id, accountId, type, occurredAtIso, createdAtIso, [accountId+type]",
      settings: "key",
      profile: "id",
    });
    // v2: shop management tables (additive — existing data untouched).
    this.version(2).stores({
      settings: "key",
      products: "id, barcode, createdAtIso",
      receipts: "id, number, createdAtIso",
      stockMoves: "id, productId, createdAtIso, [productId+type]",
    });
    // v3: fixed equipment/assets (رأس المال الثابت) — additive again.
    this.version(3).stores({
      products: "id, barcode, createdAtIso",
      receipts: "id, number, createdAtIso",
      stockMoves: "id, productId, createdAtIso, [productId+type]",
      shopAssets: "id, createdAtIso",
    });
    // v4: existing equipment is attributed to Fouad unless the user changes it.
    this.version(4)
      .stores({
        products: "id, barcode, createdAtIso",
        receipts: "id, number, createdAtIso",
        stockMoves: "id, productId, createdAtIso, [productId+type]",
        shopAssets: "id, createdAtIso",
      })
      .upgrade((transaction) =>
        transaction.table("shopAssets").toCollection().modify((asset: ShopAsset) => {
          asset.owner ??= "fouad";
        }),
      );
    this.version(5).stores({
      products: "id, barcode, createdAtIso",
      receipts: "id, number, createdAtIso",
      returns: "id, number, createdAtIso",
      stockMoves: "id, productId, createdAtIso, [productId+type]",
      shopAssets: "id, createdAtIso",
    });
    this.version(6).stores({
      products: "id, barcode, createdAtIso",
      receipts: "id, number, createdAtIso",
      returns: "id, number, createdAtIso",
      stockMoves: "id, productId, createdAtIso, [productId+type]",
      shopAssets: "id, createdAtIso",
      supplierInvoices: "id, number, supplierName, createdAtIso",
    });
    this.version(7).stores({
      shopExpenses: "id, category, createdAtIso",
      fundContributions: "id, createdAtIso",
    });
    this.version(8).stores({
      discountCoupons: "id, &code, batchId, store, status, createdAtIso",
    });
    this.version(9).stores({
      returns: "id, number, createdAtIso, receiptId",
      stockMoves: "id, productId, createdAtIso, [productId+type], refReceiptId, refReturnId",
    });
    this.version(10).stores({
      shopCashAccounts: "id, provider, phone, createdAtIso, archivedAtIso",
      shopCashMoves: "id, kind, accountId, receiptId, returnId, createdAtIso",
    });
    // v11: suppliers + supplier payments (additive, backfills suppliers from legacy names).
    this.version(11)
      .stores({
        suppliers: "id, name, createdAtIso",
        supplierPayments: "id, supplierId, invoiceId, createdAtIso",
      })
      .upgrade(async (transaction) => {
        const suppliersTable = transaction.table("suppliers");
        const paymentsTable = transaction.table("supplierPayments");
        const productsTable = transaction.table("products");
        const invoices = (await transaction.table("supplierInvoices").toArray()) as SupplierInvoice[];
        const moves = (await transaction.table("stockMoves").toArray()) as StockMove[];
        const byName = new Map<string, Supplier>();

        const ensureSupplier = async (rawName: string | undefined, timestamp: string): Promise<Supplier | undefined> => {
          const name = rawName?.trim();
          if (!name) return undefined;
          const key = name.toLocaleLowerCase("ar");
          const existing = byName.get(key);
          if (existing) return existing;
          const supplier: Supplier = {
            id: newId(),
            name,
            createdAtIso: timestamp || new Date().toISOString(),
          };
          await suppliersTable.put(supplier);
          byName.set(key, supplier);
          return supplier;
        };

        for (const invoice of invoices) {
          const supplier = await ensureSupplier(invoice.supplierName, invoice.createdAtIso);
          if (!supplier) continue;
          if (!invoice.supplierId) {
            await transaction.table("supplierInvoices").put({ ...invoice, supplierId: supplier.id });
          }
          for (const line of invoice.lines) {
            const product = (await productsTable.get(line.productId)) as Product | undefined;
            if (product && !product.supplierId) {
              await productsTable.put({ ...product, supplierId: supplier.id });
            }
          }
          if (invoice.paidPiastres > 0) {
            const payment: SupplierPayment = {
              id: newId(),
              supplierId: supplier.id,
              invoiceId: invoice.id,
              amountPiastres: invoice.paidPiastres,
              createdAtIso: invoice.createdAtIso,
            };
            await paymentsTable.put(payment);
          }
        }

        for (const move of moves) {
          if (!move.supplierName) continue;
          const supplier = await ensureSupplier(move.supplierName, move.createdAtIso);
          if (!supplier) continue;
          const product = (await productsTable.get(move.productId)) as Product | undefined;
          if (product && !product.supplierId) {
            await productsTable.put({ ...product, supplierId: supplier.id });
          }
        }
      });
    // v12: supplier invoice returns (stock out, capital down, supplier payable down).
    this.version(12).stores({
      supplierReturns: "id, number, invoiceId, supplierId, createdAtIso",
    });
    // v13: standalone cash drawer movements (inflows/outflows), unrelated to sales/funds.
    this.version(13).stores({
      shopDrawerMoves: "id, direction, createdAtIso",
    });
  }
}

export const db = new CashyDB();

/** All operations, newest first (occurredAt desc, createdAt desc as tie-break). */
export async function allOperations(): Promise<Operation[]> {
  const ops = await db.operations.toArray();
  return ops.sort((a, b) => {
    const t = b.occurredAtIso.localeCompare(a.occurredAtIso);
    return t !== 0 ? t : b.createdAtIso.localeCompare(a.createdAtIso);
  });
}

export async function allAccounts(includeArchived = false): Promise<Account[]> {
  const accounts = await db.accounts.toArray();
  const visible = includeArchived ? accounts : accounts.filter((a) => !a.archivedAtIso);
  return visible.sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso) || a.phone.localeCompare(b.phone));
}
