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
  SupplierInvoice,
  DiscountCoupon,
  ShopCashAccount,
  ShopCashMove,
} from "../shop/types";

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
