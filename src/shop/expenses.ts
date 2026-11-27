import type { ShopExpense, ShopExpenseCategory, ShopFundContribution } from "./types";

export function shopExpensesTotal(expenses: ShopExpense[]): number {
  return expenses.reduce((sum, expense) => sum + expense.amountPiastres, 0);
}

export function shopExpensesByCategory(expenses: ShopExpense[]): Record<ShopExpenseCategory, number> {
  return expenses.reduce(
    (totals, expense) => {
      totals[expense.category] += expense.amountPiastres;
      return totals;
    },
    { fouad: 0, saad: 0, shop: 0 },
  );
}

export function fundContributionsTotal(contributions: ShopFundContribution[]): number {
  return contributions.reduce((sum, contribution) => sum + contribution.amountPiastres, 0);
}

export function profitAfterExpensesAndFund(
  grossProfitPiastres: number,
  expenses: ShopExpense[],
  contributions: ShopFundContribution[],
): number {
  return grossProfitPiastres - shopExpensesTotal(expenses) + fundContributionsTotal(contributions);
}
