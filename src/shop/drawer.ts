import type { ShopDrawerMove } from "./types";

export interface ShopDrawerSummary {
  inTotalPiastres: number;
  outTotalPiastres: number;
  balancePiastres: number;
}

export function drawerSignedAmount(move: ShopDrawerMove): number {
  return move.direction === "out" ? -move.amountPiastres : move.amountPiastres;
}

/** Standalone cash drawer balance: inflows minus outflows. Never includes sales or funds. */
export function drawerSummary(moves: ShopDrawerMove[]): ShopDrawerSummary {
  let inTotalPiastres = 0;
  let outTotalPiastres = 0;
  for (const move of moves) {
    if (move.direction === "out") outTotalPiastres += move.amountPiastres;
    else inTotalPiastres += move.amountPiastres;
  }
  return {
    inTotalPiastres,
    outTotalPiastres,
    balancePiastres: inTotalPiastres - outTotalPiastres,
  };
}
