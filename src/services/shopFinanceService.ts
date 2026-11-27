import type { ShopExpense, ShopExpenseCategory, ShopFundContribution } from "../shop/types";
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
  const contribution: ShopFundContribution = {
    id: newId(),
    description,
    amountPiastres: input.amountPiastres,
    ...(note ? { note } : {}),
    createdAtIso: new Date().toISOString(),
  };
  await db.fundContributions.add(contribution);
  return contribution;
}

export async function listShopExpenses(): Promise<ShopExpense[]> {
  const expenses = await db.shopExpenses.toArray();
  return expenses.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export async function listFundContributions(): Promise<ShopFundContribution[]> {
  const contributions = await db.fundContributions.toArray();
  return contributions.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}
