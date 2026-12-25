import type { Account, Operation } from "../accounting/types";
import type {
  Product,
  Receipt,
  SaleReturn,
  ShopAsset,
  ShopExpense,
  ShopFundContribution,
  ShopCashAccount,
  ShopCashMove,
  ShopDrawerMove,
  StockMove,
  Supplier,
  SupplierInvoice,
  SupplierInvoiceLine,
  SupplierPayment,
  SupplierReturn,
  DiscountCoupon,
} from "../shop/types";
import { db, type ProfileRow, type SettingsRow } from "./db";
import { COUPON_CODE_PATTERN } from "../shop/coupons";
import { newId } from "../utils/labels";

const BACKUP_FORMAT = "basata-tech-backup";
const BACKUP_VERSION = 1;

export interface AppBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAtIso: string;
  data: {
    accounts: Account[];
    operations: Operation[];
    products: Product[];
    receipts: Receipt[];
    returns: SaleReturn[];
    stockMoves: StockMove[];
    shopAssets: ShopAsset[];
    supplierInvoices: SupplierInvoice[];
    shopExpenses: ShopExpense[];
    fundContributions: ShopFundContribution[];
    shopCashAccounts: ShopCashAccount[];
    shopCashMoves: ShopCashMove[];
    shopDrawerMoves: ShopDrawerMove[];
    discountCoupons: DiscountCoupon[];
    suppliers: Supplier[];
    supplierPayments: SupplierPayment[];
    supplierReturns: SupplierReturn[];
    settings: SettingsRow[];
    profile: ProfileRow[];
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isAccount(value: unknown): value is Account {
  return isRecord(value) && isString(value.id) && isString(value.phone) &&
    (value.label === undefined || isString(value.label)) &&
    isNonNegativeInteger(value.limitMonthlyPiastres) && isNonNegativeInteger(value.openingBalancePiastres) &&
    isString(value.createdAtIso) && (value.archivedAtIso === null || isString(value.archivedAtIso));
}

function isOperation(value: unknown): value is Operation {
  return isRecord(value) && isString(value.id) && isString(value.accountId) &&
    ["withdraw", "deposit", "cash"].includes(String(value.type)) &&
    isNonNegativeInteger(value.amountPiastres) && isString(value.occurredAtIso) && isString(value.createdAtIso) &&
    (value.note === undefined || isString(value.note));
}

function isProduct(value: unknown): value is Product {
  return isRecord(value) && isString(value.id) && isString(value.barcode) && isString(value.name) &&
    isNonNegativeInteger(value.pricePiastres) &&
    (value.costPiastres === undefined || isNonNegativeInteger(value.costPiastres)) &&
    (value.supplierId === undefined || isString(value.supplierId)) &&
    isString(value.createdAtIso) && (value.archivedAtIso === undefined || isString(value.archivedAtIso));
}

function isReceiptLine(value: unknown): boolean {
  return isRecord(value) && isString(value.productId) && isString(value.barcode) && isString(value.name) &&
    isNonNegativeInteger(value.pricePiastres) && isNonNegativeInteger(value.qty) &&
    (value.costPiastres === undefined || isNonNegativeInteger(value.costPiastres));
}

function isReceipt(value: unknown): value is Receipt {
  return isRecord(value) && isString(value.id) && isNonNegativeInteger(value.number) &&
    Array.isArray(value.lines) && value.lines.every(isReceiptLine) && isNonNegativeInteger(value.totalPiastres) &&
    (value.subtotalPiastres === undefined || isNonNegativeInteger(value.subtotalPiastres)) &&
    (value.discountCode === undefined || (isString(value.discountCode) && value.discountCode.length <= 60)) &&
    (value.discountPercent === undefined ||
      (typeof value.discountPercent === "number" && Number.isFinite(value.discountPercent) &&
        value.discountPercent > 0 && value.discountPercent <= 100)) &&
    (value.discountPiastres === undefined || isNonNegativeInteger(value.discountPiastres)) &&
    (value.couponId === undefined || isString(value.couponId)) &&
    (value.couponCode === undefined || (isString(value.couponCode) && value.couponCode.length <= 60)) &&
    (value.couponStore === undefined || ["alban_sharaf", "mr_giny"].includes(String(value.couponStore))) &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 500)) &&
    (value.updatedAtIso === undefined || isString(value.updatedAtIso)) &&
    ["cash", "vodafone", "instapay"].includes(String(value.paymentMethod)) &&
    (value.cashAccountId === undefined || isString(value.cashAccountId)) && isString(value.createdAtIso);
}

function isReturnLine(value: unknown): boolean {
  if (!isRecord(value) || !isString(value.productId) || !isString(value.barcode) || !isString(value.name) ||
      !isNonNegativeInteger(value.pricePiastres) || !isNonNegativeInteger(value.qty) ||
      (value.costPiastres !== undefined && !isNonNegativeInteger(value.costPiastres)) ||
      (value.discountPiastres !== undefined && !isNonNegativeInteger(value.discountPiastres))) {
    return false;
  }
  const lineTotal = value.pricePiastres * value.qty;
  return Number.isSafeInteger(lineTotal) &&
    (value.discountPiastres === undefined || value.discountPiastres <= lineTotal);
}

function isSaleReturn(value: unknown): value is SaleReturn {
  return isRecord(value) && isString(value.id) && isNonNegativeInteger(value.number) &&
    Array.isArray(value.lines) && value.lines.every(isReturnLine) &&
    isNonNegativeInteger(value.totalPiastres) &&
    ["cash", "vodafone", "instapay"].includes(String(value.paymentMethod)) &&
    (value.cashAccountId === undefined || isString(value.cashAccountId)) &&
    (value.receiptId === undefined || isString(value.receiptId)) &&
    (value.voidedAtIso === undefined || isString(value.voidedAtIso)) &&
    (value.voidReason === undefined || (isString(value.voidReason) && value.voidReason.length <= 200)) &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 500)) &&
    isString(value.createdAtIso);
}

function isSupplierInvoiceLine(value: unknown): value is SupplierInvoiceLine {
  if (!isRecord(value) || !isString(value.productId) || !isString(value.name) || !isString(value.barcode) ||
      !isNonNegativeInteger(value.qty) || value.qty < 1 ||
      !isNonNegativeInteger(value.unitCostPiastres) || !isNonNegativeInteger(value.lineTotalPiastres)) {
    return false;
  }
  return Number.isSafeInteger(value.unitCostPiastres * value.qty) &&
    value.lineTotalPiastres === value.unitCostPiastres * value.qty;
}

function isSupplierInvoice(value: unknown): value is SupplierInvoice {
  if (!isRecord(value) || !isString(value.id) || !isNonNegativeInteger(value.number) || value.number < 1 ||
      !isString(value.supplierName) || value.supplierName.length < 1 || value.supplierName.length > 80 ||
      (value.supplierId !== undefined && !isString(value.supplierId)) ||
      (value.reference !== undefined && (!isString(value.reference) || value.reference.length > 80)) ||
      (value.dueDateIso !== undefined && (!isString(value.dueDateIso) || Number.isNaN(Date.parse(value.dueDateIso)))) ||
      !isArrayOf(value.lines, isSupplierInvoiceLine) || value.lines.length === 0) {
    return false;
  }
  const { totalPiastres, paidPiastres, remainingPiastres, returnedPiastres } = value;
  if (!isNonNegativeInteger(totalPiastres) || totalPiastres < 1 ||
      !isNonNegativeInteger(paidPiastres) ||
      !Number.isSafeInteger(remainingPiastres) || !isString(value.createdAtIso)) {
    return false;
  }
  if (returnedPiastres !== undefined &&
      (!isNonNegativeInteger(returnedPiastres) || returnedPiastres > totalPiastres)) {
    return false;
  }
  const returned = returnedPiastres ?? 0;
  const lineTotalPiastres = value.lines.reduce((sum, line) => sum + line.lineTotalPiastres, 0);
  return Number.isSafeInteger(lineTotalPiastres) && totalPiastres === lineTotalPiastres &&
    paidPiastres <= totalPiastres &&
    remainingPiastres === totalPiastres - paidPiastres - returned;
}

function isSupplierReturn(value: unknown): value is SupplierReturn {
  if (!isRecord(value) || !isString(value.id) || !isNonNegativeInteger(value.number) || value.number < 1 ||
      !isString(value.invoiceId) || !isString(value.supplierName) ||
      !isArrayOf(value.lines, isSupplierInvoiceLine) || value.lines.length === 0 ||
      !isNonNegativeInteger(value.totalPiastres) || value.totalPiastres < 1 ||
      (value.supplierId !== undefined && !isString(value.supplierId)) ||
      (value.note !== undefined && (!isString(value.note) || value.note.length > 200)) ||
      !isString(value.createdAtIso)) {
    return false;
  }
  const lineTotalPiastres = value.lines.reduce((sum, line) => sum + line.lineTotalPiastres, 0);
  return Number.isSafeInteger(lineTotalPiastres) && value.totalPiastres === lineTotalPiastres;
}

function isStockMove(value: unknown): value is StockMove {
  return isRecord(value) && isString(value.id) && isString(value.productId) &&
    ["in", "sale", "return", "adjust"].includes(String(value.type)) && Number.isSafeInteger(value.qty) &&
    isString(value.createdAtIso) && (value.refReceiptId === undefined || isString(value.refReceiptId)) &&
    (value.refReturnId === undefined || isString(value.refReturnId)) &&
    (value.refSupplierInvoiceId === undefined || isString(value.refSupplierInvoiceId)) &&
    (value.refSupplierReturnId === undefined || isString(value.refSupplierReturnId)) &&
    (value.supplierName === undefined || (isString(value.supplierName) && value.supplierName.length <= 80)) &&
    (value.note === undefined || isString(value.note));
}

type BackupShopAsset = Omit<ShopAsset, "owner"> & { owner?: ShopAsset["owner"] };

function isShopAsset(value: unknown): value is BackupShopAsset {
  return isRecord(value) && isString(value.id) && isString(value.name) && isNonNegativeInteger(value.pricePiastres) &&
    (value.owner === undefined || value.owner === "fouad" || value.owner === "saad") &&
    (value.note === undefined || isString(value.note)) &&
    isString(value.createdAtIso);
}

function isShopExpense(value: unknown): value is ShopExpense {
  return isRecord(value) && isString(value.id) &&
    isString(value.description) && value.description.length > 0 && value.description.length <= 80 &&
    ["fouad", "saad", "shop"].includes(String(value.category)) &&
    isNonNegativeInteger(value.amountPiastres) && value.amountPiastres > 0 &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 200)) &&
    isString(value.createdAtIso);
}

function isFundContribution(value: unknown): value is ShopFundContribution {
  return isRecord(value) && isString(value.id) &&
    isString(value.description) && value.description.length > 0 && value.description.length <= 80 &&
    isNonNegativeInteger(value.amountPiastres) && value.amountPiastres > 0 &&
    (value.fund === undefined || value.fund === "general" || value.fund === "maintenance") &&
    (value.direction === undefined || value.direction === "in" || value.direction === "out") &&
    (value.direction !== "out" || value.fund === "maintenance") &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 200)) &&
    isString(value.createdAtIso);
}

function isShopCashAccount(value: unknown): value is ShopCashAccount {
  return isRecord(value) && isString(value.id) &&
    isString(value.name) && value.name.length > 0 && value.name.length <= 50 &&
    (value.provider === "vodafone" || value.provider === "instapay") &&
    isString(value.phone) && /^01[0125]\d{8}$/.test(value.phone) &&
    isNonNegativeInteger(value.openingBalancePiastres) && isString(value.createdAtIso) &&
    (value.archivedAtIso === undefined || isString(value.archivedAtIso));
}

function isShopCashMove(value: unknown): value is ShopCashMove {
  return isRecord(value) && isString(value.id) &&
    ["sale", "return", "withdraw", "deposit"].includes(String(value.kind)) &&
    Number.isSafeInteger(value.cashDeltaPiastres) &&
    Number.isSafeInteger(value.accountDeltaPiastres) &&
    (value.accountId === undefined || isString(value.accountId)) &&
    (value.receiptId === undefined || isString(value.receiptId)) &&
    (value.returnId === undefined || isString(value.returnId)) &&
    (value.customerLast4 === undefined || (isString(value.customerLast4) && /^\d{4}$/.test(value.customerLast4))) &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 200)) &&
    isString(value.createdAtIso);
}

function isShopDrawerMove(value: unknown): value is ShopDrawerMove {
  return isRecord(value) && isString(value.id) &&
    (value.direction === "in" || value.direction === "out") &&
    isNonNegativeInteger(value.amountPiastres) && value.amountPiastres > 0 &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 200)) &&
    isString(value.createdAtIso);
}

function isSupplier(value: unknown): value is Supplier {
  return isRecord(value) && isString(value.id) && isString(value.name) &&
    value.name.length > 0 && value.name.length <= 80 &&
    (value.phone === undefined || (isString(value.phone) && value.phone.length <= 30)) &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 200)) &&
    isString(value.createdAtIso);
}

function isSupplierPayment(value: unknown): value is SupplierPayment {
  return isRecord(value) && isString(value.id) && isString(value.supplierId) &&
    (value.invoiceId === undefined || isString(value.invoiceId)) &&
    isNonNegativeInteger(value.amountPiastres) && value.amountPiastres > 0 &&
    (value.note === undefined || (isString(value.note) && value.note.length <= 200)) &&
    isString(value.createdAtIso);
}

function isDiscountCoupon(value: unknown): value is DiscountCoupon {
  if (!isRecord(value) || !isString(value.id) || !isString(value.batchId) ||
      !isString(value.code) || !COUPON_CODE_PATTERN.test(value.code) ||
      !["alban_sharaf", "mr_giny"].includes(String(value.store)) ||
      !["available", "redeemed"].includes(String(value.status)) ||
      !isString(value.createdAtIso)) {
    return false;
  }
  const validDiscount = value.discountType === "fixed"
    ? isNonNegativeInteger(value.discountPiastres) && value.discountPiastres > 0
    : value.discountType === "percent" &&
      typeof value.discountPercent === "number" && Number.isFinite(value.discountPercent) &&
      value.discountPercent > 0 && value.discountPercent <= 100;
  if (!validDiscount) return false;
  if (value.status === "available") {
    return value.redeemedAtIso === undefined && value.redeemedReceiptId === undefined;
  }
  return isString(value.redeemedAtIso) && isString(value.redeemedReceiptId);
}

function isSettingsRow(value: unknown): value is SettingsRow {
  return isRecord(value) &&
    ["previewData", "receiptSeq", "returnSeq", "supplierInvoiceSeq", "supplierReturnSeq", "shopCashOpening", "shopCashOpeningDate", "shopCashStartedAt"].includes(String(value.key)) &&
    isString(value.value);
}

function isProfileRow(value: unknown): value is ProfileRow {
  return isRecord(value) && value.id === "me" && isString(value.name) && isString(value.email);
}

function isArrayOf<T>(value: unknown, guard: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(guard);
}

export async function createBackup(): Promise<AppBackup> {
  const [accounts, operations, products, receipts, returns, stockMoves, shopAssets, supplierInvoices, shopExpenses, fundContributions, shopCashAccounts, shopCashMoves, shopDrawerMoves, discountCoupons, suppliers, supplierPayments, supplierReturns, settings, profile] = await db.transaction(
    "r",
    [db.accounts, db.operations, db.products, db.receipts, db.returns, db.stockMoves, db.shopAssets, db.supplierInvoices, db.shopExpenses, db.fundContributions, db.shopCashAccounts, db.shopCashMoves, db.shopDrawerMoves, db.discountCoupons, db.suppliers, db.supplierPayments, db.supplierReturns, db.settings, db.profile],
    () => Promise.all([
      db.accounts.toArray(),
      db.operations.toArray(),
      db.products.toArray(),
      db.receipts.toArray(),
      db.returns.toArray(),
      db.stockMoves.toArray(),
      db.shopAssets.toArray(),
      db.supplierInvoices.toArray(),
      db.shopExpenses.toArray(),
      db.fundContributions.toArray(),
      db.shopCashAccounts.toArray(),
      db.shopCashMoves.toArray(),
      db.shopDrawerMoves.toArray(),
      db.discountCoupons.toArray(),
      db.suppliers.toArray(),
      db.supplierPayments.toArray(),
      db.supplierReturns.toArray(),
      db.settings.toArray(),
      db.profile.toArray(),
    ]),
  );
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAtIso: new Date().toISOString(),
    data: {
      accounts,
      operations,
      products,
      receipts,
      returns,
      stockMoves,
      shopAssets,
      supplierInvoices,
      shopExpenses,
      fundContributions,
      shopCashAccounts,
      shopCashMoves,
      shopDrawerMoves,
      discountCoupons,
      suppliers,
      supplierPayments,
      supplierReturns,
      settings,
      profile,
    },
  };
}

export function parseBackup(text: string): AppBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("invalid_backup_json");
  }
  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION ||
      !isString(parsed.createdAtIso) || !isRecord(parsed.data)) {
    throw new Error("unsupported_backup");
  }

  const data = parsed.data;
  if (!isArrayOf(data.accounts, isAccount) ||
      !isArrayOf(data.operations, isOperation) ||
      !isArrayOf(data.products, isProduct) ||
      !isArrayOf(data.receipts, isReceipt) ||
      (data.returns !== undefined && !isArrayOf(data.returns, isSaleReturn)) ||
      !isArrayOf(data.stockMoves, isStockMove) ||
      !isArrayOf(data.shopAssets, isShopAsset) ||
      (data.supplierInvoices !== undefined && !isArrayOf(data.supplierInvoices, isSupplierInvoice)) ||
      (data.shopExpenses !== undefined && !isArrayOf(data.shopExpenses, isShopExpense)) ||
      (data.fundContributions !== undefined && !isArrayOf(data.fundContributions, isFundContribution)) ||
      (data.shopCashAccounts !== undefined && !isArrayOf(data.shopCashAccounts, isShopCashAccount)) ||
      (data.shopCashMoves !== undefined && !isArrayOf(data.shopCashMoves, isShopCashMove)) ||
      (data.shopDrawerMoves !== undefined && !isArrayOf(data.shopDrawerMoves, isShopDrawerMove)) ||
      (data.discountCoupons !== undefined && !isArrayOf(data.discountCoupons, isDiscountCoupon)) ||
      (data.suppliers !== undefined && !isArrayOf(data.suppliers, isSupplier)) ||
      (data.supplierPayments !== undefined && !isArrayOf(data.supplierPayments, isSupplierPayment)) ||
      (data.supplierReturns !== undefined && !isArrayOf(data.supplierReturns, isSupplierReturn)) ||
      !isArrayOf(data.settings, isSettingsRow) ||
      !isArrayOf(data.profile, isProfileRow)) {
    throw new Error("invalid_backup_data");
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAtIso: parsed.createdAtIso,
    data: {
      accounts: data.accounts,
      operations: data.operations,
      products: data.products,
      receipts: data.receipts,
      returns: data.returns ?? [],
      stockMoves: data.stockMoves,
      shopAssets: data.shopAssets.map((asset) => ({ ...asset, owner: asset.owner ?? "fouad" })),
      supplierInvoices: data.supplierInvoices ?? [],
      shopExpenses: data.shopExpenses ?? [],
      fundContributions: data.fundContributions ?? [],
      shopCashAccounts: data.shopCashAccounts ?? [],
      shopCashMoves: data.shopCashMoves ?? [],
      shopDrawerMoves: data.shopDrawerMoves ?? [],
      discountCoupons: data.discountCoupons ?? [],
      suppliers: data.suppliers ?? [],
      supplierPayments: data.supplierPayments ?? [],
      supplierReturns: data.supplierReturns ?? [],
      settings: data.settings,
      profile: data.profile,
    },
  };
}

export async function downloadBackup(): Promise<void> {
  const backup = await createBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `basata-tech-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function restoreBackup(backup: AppBackup): Promise<void> {
  await db.transaction(
    "rw",
    [db.accounts, db.operations, db.products, db.receipts, db.returns, db.stockMoves, db.shopAssets, db.supplierInvoices, db.shopExpenses, db.fundContributions, db.shopCashAccounts, db.shopCashMoves, db.shopDrawerMoves, db.discountCoupons, db.suppliers, db.supplierPayments, db.supplierReturns, db.settings, db.profile],
    async () => {
      await Promise.all([
        db.accounts.clear(),
        db.operations.clear(),
        db.products.clear(),
        db.receipts.clear(),
        db.returns.clear(),
        db.stockMoves.clear(),
        db.shopAssets.clear(),
        db.supplierInvoices.clear(),
        db.shopExpenses.clear(),
        db.fundContributions.clear(),
        db.shopCashAccounts.clear(),
        db.shopCashMoves.clear(),
        db.shopDrawerMoves.clear(),
        db.discountCoupons.clear(),
        db.suppliers.clear(),
        db.supplierPayments.clear(),
        db.supplierReturns.clear(),
        db.settings.clear(),
        db.profile.clear(),
      ]);
      if (backup.data.accounts.length) await db.accounts.bulkAdd(backup.data.accounts);
      if (backup.data.operations.length) await db.operations.bulkAdd(backup.data.operations);
      if (backup.data.products.length) await db.products.bulkAdd(backup.data.products);
      if (backup.data.receipts.length) await db.receipts.bulkAdd(backup.data.receipts);
      if (backup.data.returns.length) await db.returns.bulkAdd(backup.data.returns);
      if (backup.data.stockMoves.length) await db.stockMoves.bulkAdd(backup.data.stockMoves);
      if (backup.data.shopAssets.length) await db.shopAssets.bulkAdd(backup.data.shopAssets);
      if (backup.data.supplierInvoices.length) await db.supplierInvoices.bulkAdd(backup.data.supplierInvoices);
      if (backup.data.shopExpenses.length) await db.shopExpenses.bulkAdd(backup.data.shopExpenses);
      if (backup.data.fundContributions.length) await db.fundContributions.bulkAdd(backup.data.fundContributions);
      if (backup.data.shopCashAccounts.length) await db.shopCashAccounts.bulkAdd(backup.data.shopCashAccounts);
      if (backup.data.shopCashMoves.length) await db.shopCashMoves.bulkAdd(backup.data.shopCashMoves);
      if (backup.data.shopDrawerMoves.length) await db.shopDrawerMoves.bulkAdd(backup.data.shopDrawerMoves);
      if (backup.data.discountCoupons.length) await db.discountCoupons.bulkAdd(backup.data.discountCoupons);
      if (backup.data.suppliers.length) await db.suppliers.bulkAdd(backup.data.suppliers);
      if (backup.data.supplierPayments.length) await db.supplierPayments.bulkAdd(backup.data.supplierPayments);
      if (backup.data.supplierReturns.length) await db.supplierReturns.bulkAdd(backup.data.supplierReturns);
      if (backup.data.settings.length) await db.settings.bulkAdd(backup.data.settings);
      if (backup.data.profile.length) await db.profile.bulkAdd(backup.data.profile);

      // Older backups have supplier names but no supplier rows: link them now.
      const invoices = await db.supplierInvoices.toArray();
      if (invoices.some((invoice) => !invoice.supplierId)) {
        const suppliers = await db.suppliers.toArray();
        const byName = new Map(suppliers.map((supplier) => [supplier.name.trim().toLocaleLowerCase("ar"), supplier]));
        for (const invoice of invoices) {
          if (invoice.supplierId) continue;
          const name = invoice.supplierName.trim();
          const key = name.toLocaleLowerCase("ar");
          let supplier = byName.get(key);
          if (!supplier) {
            supplier = {
              id: newId(),
              name,
              createdAtIso: invoice.createdAtIso,
            };
            await db.suppliers.put(supplier);
            byName.set(key, supplier);
          }
          await db.supplierInvoices.put({ ...invoice, supplierId: supplier.id });
          if (invoice.paidPiastres > 0) {
            const existingPayment = await db.supplierPayments.where("invoiceId").equals(invoice.id).first();
            if (!existingPayment) {
              await db.supplierPayments.put({
                id: newId(),
                supplierId: supplier.id,
                invoiceId: invoice.id,
                amountPiastres: invoice.paidPiastres,
                createdAtIso: invoice.createdAtIso,
              });
            }
          }
          for (const line of invoice.lines) {
            const product = await db.products.get(line.productId);
            if (product && !product.supplierId) {
              await db.products.put({ ...product, supplierId: supplier.id });
            }
          }
        }
      }
    },
  );
}
