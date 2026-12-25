import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { listShopDrawerMoves, saveShopDrawerMove } from "./shopDrawerService";

beforeEach(async () => {
  await db.shopDrawerMoves.clear();
});

describe("shop drawer movements", () => {
  it("records inflows and outflows with an optional note", async () => {
    const inflow = await saveShopDrawerMove({
      direction: "in",
      amountPiastres: 10_000,
      note: "رصيد بداية",
    });
    const outflow = await saveShopDrawerMove({
      direction: "out",
      amountPiastres: 3_500,
      note: "  مصاريف نقل  ",
    });
    const noNote = await saveShopDrawerMove({
      direction: "in",
      amountPiastres: 2_000,
      note: "   ",
    });

    expect(inflow).toMatchObject({ direction: "in", amountPiastres: 10_000, note: "رصيد بداية" });
    expect(outflow).toMatchObject({ direction: "out", amountPiastres: 3_500, note: "مصاريف نقل" });
    expect(noNote.note).toBeUndefined();

    await expect(listShopDrawerMoves()).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: inflow.id }),
        expect.objectContaining({ id: outflow.id }),
        expect.objectContaining({ id: noNote.id }),
      ]),
    );
  });

  it("rejects invalid amounts, long notes, and overdrawing the drawer", async () => {
    await expect(saveShopDrawerMove({ direction: "in", amountPiastres: 0 }))
      .rejects.toThrow("invalid_amount");
    await expect(saveShopDrawerMove({ direction: "in", amountPiastres: -100 }))
      .rejects.toThrow("invalid_amount");
    await expect(saveShopDrawerMove({
      direction: "in",
      amountPiastres: 1_000,
      note: "x".repeat(201),
    })).rejects.toThrow("invalid_note");

    await saveShopDrawerMove({ direction: "in", amountPiastres: 5_000 });
    await expect(saveShopDrawerMove({ direction: "out", amountPiastres: 5_001 }))
      .rejects.toThrow("insufficient_drawer_balance");
    await expect(db.shopDrawerMoves.count()).resolves.toBe(1);

    await saveShopDrawerMove({ direction: "out", amountPiastres: 5_000 });
    await expect(db.shopDrawerMoves.count()).resolves.toBe(2);
  });
});
