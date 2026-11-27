import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { listFundContributions, listShopExpenses, saveFundContribution, saveShopExpense } from "./shopFinanceService";

describe("shop finance records", () => {
  beforeEach(async () => {
    await Promise.all([db.shopExpenses.clear(), db.fundContributions.clear()]);
  });

  it("saves categorized expenses and fund contributions as separate entries", async () => {
    const expense = await saveShopExpense({
      description: "مواصلات",
      category: "fouad",
      amountPiastres: 2500,
    });
    const contribution = await saveFundContribution({
      description: "دعم الصندوق",
      amountPiastres: 5000,
    });

    expect(await listShopExpenses()).toEqual([expect.objectContaining({
      id: expense.id,
      description: "مواصلات",
      category: "fouad",
      amountPiastres: 2500,
    })]);
    expect(await listFundContributions()).toEqual([expect.objectContaining({
      id: contribution.id,
      description: "دعم الصندوق",
      amountPiastres: 5000,
    })]);
  });

  it("rejects zero or invalid expense amounts", async () => {
    await expect(saveShopExpense({
      description: "مصروف",
      category: "shop",
      amountPiastres: 0,
    })).rejects.toThrow("invalid_amount");
  });
});
