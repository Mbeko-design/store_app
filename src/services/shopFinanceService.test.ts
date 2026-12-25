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
    await expect(saveFundContribution({
      description: "دعم",
      amountPiastres: 0,
    })).rejects.toThrow("invalid_amount");
  });

  it("records maintenance support deposits and withdrawals within the available balance", async () => {
    const deposit = await saveFundContribution({
      description: "دعم الصيانة للصندوق",
      amountPiastres: 8_000,
      fund: "maintenance",
      direction: "in",
    });
    const withdrawal = await saveFundContribution({
      description: "شراء منتجات",
      amountPiastres: 3_000,
      fund: "maintenance",
      direction: "out",
    });

    expect(deposit).toMatchObject({ fund: "maintenance", direction: "in", amountPiastres: 8_000 });
    expect(withdrawal).toMatchObject({ fund: "maintenance", direction: "out", amountPiastres: 3_000 });
    await expect(listFundContributions()).resolves.toEqual([
      expect.objectContaining({ id: withdrawal.id }),
      expect.objectContaining({ id: deposit.id }),
    ]);

    await expect(saveFundContribution({
      description: "سحب أكبر من الرصيد",
      amountPiastres: 6_000,
      fund: "maintenance",
      direction: "out",
    })).rejects.toThrow("insufficient_fund");

    await expect(saveFundContribution({
      description: "سحب من دعم الصندوق",
      amountPiastres: 1_000,
      fund: "general",
      direction: "out",
    })).rejects.toThrow("withdraw_not_supported");
  });
});
