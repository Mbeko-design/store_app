import type { ShopCashAccount, ShopCashMove } from "./types";

export interface ShopCashBalance {
  cashPiastres: number;
  accounts: Map<string, number>;
}

export function shopCashBalance(
  openingCashPiastres: number,
  accounts: ShopCashAccount[],
  moves: ShopCashMove[],
  cashMoves: ShopCashMove[] = moves,
): ShopCashBalance {
  const balances = new Map(accounts.map((account) => [account.id, account.openingBalancePiastres]));
  const cashPiastres = openingCashPiastres +
    cashMoves.reduce((sum, move) => sum + move.cashDeltaPiastres, 0);

  for (const move of moves) {
    if (move.accountId) {
      balances.set(
        move.accountId,
        (balances.get(move.accountId) ?? 0) + move.accountDeltaPiastres,
      );
    }
  }

  return { cashPiastres, accounts: balances };
}
