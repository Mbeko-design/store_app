import type { ShopDrawerDirection, ShopDrawerMove } from "../shop/types";
import { drawerSummary } from "../shop/drawer";
import { newId } from "../utils/labels";
import { db } from "./db";

export interface SaveShopDrawerMoveInput {
  direction: ShopDrawerDirection;
  amountPiastres: number;
  note?: string;
}

export async function listShopDrawerMoves(): Promise<ShopDrawerMove[]> {
  const moves = await db.shopDrawerMoves.toArray();
  return moves.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export async function saveShopDrawerMove(input: SaveShopDrawerMoveInput): Promise<ShopDrawerMove> {
  if (input.direction !== "in" && input.direction !== "out") {
    throw new Error("invalid_drawer_direction");
  }
  if (!Number.isSafeInteger(input.amountPiastres) || input.amountPiastres <= 0) {
    throw new Error("invalid_amount");
  }
  const note = input.note?.trim();
  if (note && note.length > 200) throw new Error("invalid_note");

  return db.transaction("rw", db.shopDrawerMoves, async () => {
    if (input.direction === "out") {
      const current = await db.shopDrawerMoves.toArray();
      if (input.amountPiastres > drawerSummary(current).balancePiastres) {
        throw new Error("insufficient_drawer_balance");
      }
    }
    const move: ShopDrawerMove = {
      id: newId(),
      direction: input.direction,
      amountPiastres: input.amountPiastres,
      ...(note ? { note } : {}),
      createdAtIso: new Date().toISOString(),
    };
    await db.shopDrawerMoves.add(move);
    return move;
  });
}
