import type {
  PaymentMethod,
  Receipt,
  SaleReturn,
  ShopCashAccount,
  ShopCashMove,
  ShopCashProvider,
} from "../shop/types";
import { shopCashBalance } from "../shop/cash";
import { newId } from "../utils/labels";
import { normalizePhone, validatePhone } from "../validation/phone";
import { db } from "./db";

const OPENING_KEY = "shopCashOpening";
const OPENING_DATE_KEY = "shopCashOpeningDate";
const STARTED_AT_KEY = "shopCashStartedAt";

export interface ShopCashOverview {
  isInitialized: boolean;
  openingCashPiastres: number;
  cashDate: string;
  accounts: ShopCashAccount[];
  moves: ShopCashMove[];
  cashBalancePiastres: number;
  accountBalances: Map<string, number>;
}

function normalizeDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function paymentProvider(method: PaymentMethod): ShopCashProvider | undefined {
  if (method === "vodafone") return "vodafone";
  if (method === "instapay") return "instapay";
  return undefined;
}

export async function listShopCashAccounts(includeArchived = false): Promise<ShopCashAccount[]> {
  const accounts = await db.shopCashAccounts.toArray();
  return accounts
    .filter((account) => includeArchived || !account.archivedAtIso)
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

export async function getShopCashOverview(): Promise<ShopCashOverview> {
  const today = dateKey(new Date());
  const [opening, openingDate, accounts, moves] = await Promise.all([
    db.settings.get(OPENING_KEY),
    db.settings.get(OPENING_DATE_KEY),
    listShopCashAccounts(true),
    db.shopCashMoves.toArray(),
  ]);
  const isInitialized = Boolean(opening && openingDate?.value === today);
  const openingCashPiastres = isInitialized && opening ? Number(opening.value) : 0;
  const todaysMoves = moves.filter((move) => dateKey(new Date(move.createdAtIso)) === today);
  const balances = shopCashBalance(openingCashPiastres, accounts, moves, todaysMoves);
  return {
    isInitialized,
    openingCashPiastres,
    cashDate: today,
    accounts,
    moves: moves.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    cashBalancePiastres: balances.cashPiastres,
    accountBalances: balances.accounts,
  };
}

export async function setShopCashOpeningBalance(openingCashPiastres: number): Promise<void> {
  if (!Number.isSafeInteger(openingCashPiastres) || openingCashPiastres < 0) {
    throw new Error("invalid_opening_balance");
  }
  await db.transaction("rw", db.settings, async () => {
    const [openingDate, startedAt] = await Promise.all([
      db.settings.get(OPENING_DATE_KEY),
      db.settings.get(STARTED_AT_KEY),
    ]);
    const today = dateKey(new Date());
    await db.settings.put({ key: OPENING_KEY, value: String(openingCashPiastres) });
    await db.settings.put({ key: OPENING_DATE_KEY, value: today });
    if (!startedAt || openingDate?.value !== today) {
      await db.settings.put({ key: STARTED_AT_KEY, value: new Date().toISOString() });
    }
  });
}

export interface CreateShopCashAccountInput {
  name: string;
  provider: ShopCashProvider;
  phone: string;
  openingBalancePiastres: number;
}

export async function createShopCashAccount(input: CreateShopCashAccountInput): Promise<ShopCashAccount> {
  const name = input.name.trim();
  const phoneInput = normalizeDigits(input.phone.trim());
  const phone = normalizePhone(phoneInput);
  if (!name || name.length > 50) throw new Error("invalid_account_name");
  if (input.provider !== "vodafone" && input.provider !== "instapay") throw new Error("invalid_provider");
  if (validatePhone(phoneInput)) throw new Error("invalid_account_phone");
  if (!Number.isSafeInteger(input.openingBalancePiastres) || input.openingBalancePiastres < 0) {
    throw new Error("invalid_opening_balance");
  }

  return db.transaction("rw", db.shopCashAccounts, async () => {
    const existing = await db.shopCashAccounts
      .where("provider")
      .equals(input.provider)
      .filter((account) => account.phone === phone && !account.archivedAtIso)
      .first();
    if (existing) throw new Error("duplicate_shop_cash_account");

    const account: ShopCashAccount = {
      id: newId(),
      name,
      provider: input.provider,
      phone,
      openingBalancePiastres: input.openingBalancePiastres,
      createdAtIso: new Date().toISOString(),
    };
    await db.shopCashAccounts.add(account);
    return account;
  });
}

export async function removeShopCashAccount(accountId: string): Promise<"deleted" | "archived"> {
  return db.transaction("rw", db.shopCashAccounts, db.shopCashMoves, async () => {
    const account = await db.shopCashAccounts.get(accountId);
    if (!account) throw new Error("shop_cash_account_not_found");
    const hasHistory = await db.shopCashMoves.where("accountId").equals(accountId).count();
    if (hasHistory > 0 || account.openingBalancePiastres !== 0) {
      await db.shopCashAccounts.put({ ...account, archivedAtIso: new Date().toISOString() });
      return "archived";
    }
    await db.shopCashAccounts.delete(accountId);
    return "deleted";
  });
}

export interface CreateShopCashTransferInput {
  kind: "withdraw" | "deposit";
  accountId: string;
  cashAmountPiastres: number;
  accountAmountPiastres: number;
  customerLast4: string;
  note?: string;
}

export async function createShopCashTransfer(input: CreateShopCashTransferInput): Promise<ShopCashMove> {
  if (!Number.isSafeInteger(input.cashAmountPiastres) || input.cashAmountPiastres <= 0 ||
      !Number.isSafeInteger(input.accountAmountPiastres) || input.accountAmountPiastres <= 0) {
    throw new Error("invalid_transfer_amount");
  }
  const customerLast4 = normalizeDigits(input.customerLast4.trim());
  if (!/^\d{4}$/.test(customerLast4)) throw new Error("invalid_customer_last4");
  const note = input.note?.trim();
  if (note && note.length > 200) throw new Error("invalid_transfer_note");

  return db.transaction("rw", db.settings, db.shopCashAccounts, db.shopCashMoves, async () => {
    const [opening, openingDate, startedAt, account] = await Promise.all([
      db.settings.get(OPENING_KEY),
      db.settings.get(OPENING_DATE_KEY),
      db.settings.get(STARTED_AT_KEY),
      db.shopCashAccounts.get(input.accountId),
    ]);
    const today = dateKey(new Date());
    if (!opening || openingDate?.value !== today || !startedAt) {
      throw new Error("shop_cash_not_initialized");
    }
    if (!account || account.archivedAtIso) throw new Error("shop_cash_account_unavailable");
    if (input.kind !== "withdraw" && input.kind !== "deposit") throw new Error("invalid_transfer_kind");

    const accounts = await db.shopCashAccounts.toArray();
    const moves = await db.shopCashMoves.toArray();
    const todaysMoves = moves.filter((move) => dateKey(new Date(move.createdAtIso)) === today);
    const balance = shopCashBalance(Number(opening.value), accounts, moves, todaysMoves);
    if (input.kind === "withdraw" && balance.cashPiastres < input.cashAmountPiastres) {
      throw new Error("insufficient_shop_cash");
    }
    if (input.kind === "deposit" &&
        (balance.accounts.get(account.id) ?? 0) < input.accountAmountPiastres) {
      throw new Error("insufficient_account_balance");
    }

    const move: ShopCashMove = {
      id: newId(),
      kind: input.kind,
      cashDeltaPiastres: input.kind === "withdraw" ? -input.cashAmountPiastres : input.cashAmountPiastres,
      accountId: account.id,
      accountDeltaPiastres: input.kind === "withdraw" ? input.accountAmountPiastres : -input.accountAmountPiastres,
      customerLast4,
      ...(note ? { note } : {}),
      createdAtIso: new Date().toISOString(),
    };
    await db.shopCashMoves.add(move);
    return move;
  });
}

async function shouldTrackReceipt(receipt: Receipt, account?: ShopCashAccount): Promise<boolean> {
  if (account) return receipt.createdAtIso >= account.createdAtIso;
  const [openingDate, startedAt] = await Promise.all([
    db.settings.get(OPENING_DATE_KEY),
    db.settings.get(STARTED_AT_KEY),
  ]);
  return Boolean(
    openingDate?.value === dateKey(new Date(receipt.createdAtIso)) &&
    startedAt &&
    receipt.createdAtIso >= startedAt.value,
  );
}

export async function syncReceiptCashMove(receipt: Receipt): Promise<void> {
  const existing = await db.shopCashMoves.where("receiptId").equals(receipt.id).first();
  const provider = paymentProvider(receipt.paymentMethod);
  const account = receipt.cashAccountId ? await db.shopCashAccounts.get(receipt.cashAccountId) : undefined;
  if (receipt.paymentMethod === "cash" && receipt.cashAccountId) {
    throw new Error("cash_payment_cannot_select_account");
  }
  if (provider && (!account || account.provider !== provider)) {
    throw new Error("shop_cash_account_required");
  }
  if (provider && account?.archivedAtIso && !existing) {
    throw new Error("shop_cash_account_unavailable");
  }
  if (!existing && !(await shouldTrackReceipt(receipt, account))) return;

  const move: ShopCashMove = {
    id: existing?.id ?? newId(),
    kind: "sale",
    cashDeltaPiastres: receipt.paymentMethod === "cash" ? receipt.totalPiastres : 0,
    ...(receipt.cashAccountId ? { accountId: receipt.cashAccountId } : {}),
    accountDeltaPiastres: provider ? receipt.totalPiastres : 0,
    receiptId: receipt.id,
    createdAtIso: existing?.createdAtIso ?? receipt.createdAtIso,
  };
  await db.shopCashMoves.put(move);
}

export async function recordReturnCashMove(record: SaleReturn): Promise<void> {
  const provider = paymentProvider(record.paymentMethod);
  const account = record.cashAccountId ? await db.shopCashAccounts.get(record.cashAccountId) : undefined;
  if (record.paymentMethod === "cash" && record.cashAccountId) {
    throw new Error("cash_payment_cannot_select_account");
  }
  if (provider && (!account || account.provider !== provider)) {
    throw new Error("shop_cash_account_required");
  }
  if (record.paymentMethod === "cash") {
    const [openingDate, startedAt] = await Promise.all([
      db.settings.get(OPENING_DATE_KEY),
      db.settings.get(STARTED_AT_KEY),
    ]);
    if (!openingDate || openingDate.value !== dateKey(new Date(record.createdAtIso)) ||
        !startedAt || record.createdAtIso < startedAt.value) return;
  }

  await db.shopCashMoves.add({
    id: newId(),
    kind: "return",
    cashDeltaPiastres: record.paymentMethod === "cash" ? -record.totalPiastres : 0,
    ...(record.cashAccountId ? { accountId: record.cashAccountId } : {}),
    accountDeltaPiastres: provider ? -record.totalPiastres : 0,
    returnId: record.id,
    createdAtIso: record.createdAtIso,
  });
}
