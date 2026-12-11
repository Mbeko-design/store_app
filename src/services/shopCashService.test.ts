import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import {
  createShopCashAccount,
  createShopCashTransfer,
  getShopCashOverview,
  removeShopCashAccount,
  setShopCashOpeningBalance,
} from "./shopCashService";

beforeEach(async () => {
  await Promise.all([
    db.settings.clear(),
    db.shopCashAccounts.clear(),
    db.shopCashMoves.clear(),
    db.receipts.clear(),
    db.returns.clear(),
  ]);
});

describe("shop cash management", () => {
  it("tracks separate cash and wallet deltas for withdrawals and deposits", async () => {
    await setShopCashOpeningBalance(10_000);
    const account = await createShopCashAccount({
      name: "رقم سعد",
      provider: "vodafone",
      phone: "01012345678",
      openingBalancePiastres: 5_000,
    });

    await createShopCashTransfer({
      kind: "withdraw",
      accountId: account.id,
      cashAmountPiastres: 4_000,
      accountAmountPiastres: 4_200,
      customerLast4: "١٢٣٤",
    });
    await createShopCashTransfer({
      kind: "deposit",
      accountId: account.id,
      cashAmountPiastres: 2_000,
      accountAmountPiastres: 2_100,
      customerLast4: "5678",
    });

    const overview = await getShopCashOverview();
    expect(overview.cashBalancePiastres).toBe(8_000);
    expect(overview.accountBalances.get(account.id)).toBe(7_100);
    expect(overview.moves.map((move) => move.customerLast4)).toEqual(["5678", "1234"]);
  });

  it("rejects a transfer that would overdraw the cash box and preserves history on account removal", async () => {
    await setShopCashOpeningBalance(1_000);
    const account = await createShopCashAccount({
      name: "رقم المحل",
      provider: "instapay",
      phone: "01112345678",
      openingBalancePiastres: 0,
    });

    await expect(createShopCashTransfer({
      kind: "withdraw",
      accountId: account.id,
      cashAmountPiastres: 1_001,
      accountAmountPiastres: 1_001,
      customerLast4: "1234",
    })).rejects.toThrow("insufficient_shop_cash");
    await expect(db.shopCashMoves.count()).resolves.toBe(0);

    await createShopCashTransfer({
      kind: "withdraw",
      accountId: account.id,
      cashAmountPiastres: 500,
      accountAmountPiastres: 500,
      customerLast4: "1234",
    });
    await expect(removeShopCashAccount(account.id)).resolves.toBe("archived");
    await expect(db.shopCashAccounts.get(account.id)).resolves.toMatchObject({
      archivedAtIso: expect.any(String),
    });
  });

  it("deletes an account with no transaction history", async () => {
    const account = await createShopCashAccount({
      name: "رقم للتجربة",
      provider: "vodafone",
      phone: "01212345678",
      openingBalancePiastres: 0,
    });
    await expect(removeShopCashAccount(account.id)).resolves.toBe("deleted");
    await expect(db.shopCashAccounts.get(account.id)).resolves.toBeUndefined();
  });

  it("archives an account with an opening balance so its balance is preserved", async () => {
    const account = await createShopCashAccount({
      name: "رقم برصيد",
      provider: "vodafone",
      phone: "01098765432",
      openingBalancePiastres: 2_500,
    });

    await expect(removeShopCashAccount(account.id)).resolves.toBe("archived");
    await expect(db.shopCashAccounts.get(account.id)).resolves.toMatchObject({
      openingBalancePiastres: 2_500,
      archivedAtIso: expect.any(String),
    });
  });
});
