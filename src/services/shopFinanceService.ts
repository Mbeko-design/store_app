import type {
  ShopExpense,
  ShopExpenseCategory,
  ShopFundContribution,
  ShopFundDirection,
  ShopFundKind,
} from "../shop/types";
import { fundBalances } from "../shop/expenses";
import { newId } from "../utils/labels";
import { db } from "./db";

export interface SaveShopExpenseInput {
  description: string;
  category: ShopExpenseCategory;
  amountPiastres: number;
  note?: string;
}

export interface SaveFundContributionInput {
  description: string;
  amountPiastres: number;
  fund?: ShopFundKind;
  direction?: ShopFundDirection;
  note?: string;
}

function normalizedText(value: string, maxLength: number): string {
  const text = value.trim();
  if (!text || text.length > maxLength) throw new Error("invalid_description");
  return text;
}

function validateAmount(amountPiastres: number): void {
  if (!Number.isSafeInteger(amountPiastres) || amountPiastres <= 0) throw new Error("invalid_amount");
}

function normalizedNote(note: string | undefined): string | undefined {
  const text = note?.trim();
  if (text && text.length > 200) throw new Error("invalid_note");
  return text || undefined;
}

export async function saveShopExpense(input: SaveShopExpenseInput): Promise<ShopExpense> {
  const description = normalizedText(input.description, 80);
  if (!["fouad", "saad", "shop"].includes(input.category)) throw new Error("invalid_category");
  validateAmount(input.amountPiastres);
  const note = normalizedNote(input.note);
  const expense: ShopExpense = {
    id: newId(),
    description,
    category: input.category,
    amountPiastres: input.amountPiastres,
    ...(note ? { note } : {}),
    createdAtIso: new Date().toISOString(),
  };
  await db.shopExpenses.add(expense);
  return expense;
}

export async function saveFundContribution(input: SaveFundContributionInput): Promise<ShopFundContribution> {
  const description = normalizedText(input.description, 80);
  validateAmount(input.amountPiastres);
  const note = normalizedNote(input.note);
  const fund: ShopFundKind = input.fund ?? "general";
  const direction: ShopFundDirection = input.direction ?? "in";
  if (fund !== "general" && fund !== "maintenance") throw new Error("invalid_fund");
  if (direction !== "in" && direction !== "out") throw new Error("invalid_direction");
  if (fund === "general" && direction === "out") throw new Error("withdraw_not_supported");

  return db.transaction("rw", db.fundContributions, async () => {
    if (direction === "out") {
      const existing = await db.fundContributions.toArray();
      const balance = fundBalances(existing).maintenanceBalancePiastres;
      if (input.amountPiastres > balance) throw new Error("insufficient_fund");
    }
    const contribution: ShopFundContribution = {
      id: newId(),
      description,
      amountPiastres: input.amountPiastres,
      fund,
      direction,
      ...(note ? { note } : {}),
      createdAtIso: new Date().toISOString(),
    };
    await db.fundContributions.add(contribution);
    return contribution;
  });
}

export async function listShopExpenses(): Promise<ShopExpense[]> {
  const expenses = await db.shopExpenses.toArray();
  return expenses.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export async function listFundContributions(): Promise<ShopFundContribution[]> {
  const contributions = await db.fundContributions.toArray();
  return contributions.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}
