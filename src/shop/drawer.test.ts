import { describe, expect, it } from "vitest";
import { drawerSummary } from "./drawer";
import type { ShopDrawerMove } from "./types";

describe("cash drawer summary", () => {
  it("starts from zero and adds inflows minus outflows", () => {
    expect(drawerSummary([])).toEqual({
      inTotalPiastres: 0,
      outTotalPiastres: 0,
      balancePiastres: 0,
    });

    const moves: ShopDrawerMove[] = [
      { id: "d1", direction: "in", amountPiastres: 50_000, note: "رصيد افتتاحي", createdAtIso: "2026-12-01T10:00:00.000Z" },
      { id: "d2", direction: "in", amountPiastres: 20_000, createdAtIso: "2026-12-01T11:00:00.000Z" },
      { id: "d3", direction: "out", amountPiastres: 15_000, note: "سحب نقدي", createdAtIso: "2026-12-01T12:00:00.000Z" },
    ];

    expect(drawerSummary(moves)).toEqual({
      inTotalPiastres: 70_000,
      outTotalPiastres: 15_000,
      balancePiastres: 55_000,
    });
  });
});
