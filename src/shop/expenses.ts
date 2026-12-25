import type {
  ShopExpense,
  ShopExpenseCategory,
  ShopFundContribution,
  ShopFundDirection,
  ShopFundKind,
} from "./types";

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

export function fundKindOf(record: ShopFundContribution): ShopFundKind {
  return record.fund ?? "general";
}

export function fundDirectionOf(record: ShopFundContribution): ShopFundDirection {
  return record.direction ?? "in";
}

/** Signed effect on the fund balance/profit: deposits are +, withdrawals (maintenance purchases) are −. */
export function fundSignedAmount(record: ShopFundContribution): number {
  return fundDirectionOf(record) === "out" ? -record.amountPiastres : record.amountPiastres;
}

/** Net support added to profit across both funds (دعم الصندوق + دعم الصيانة deposits − withdrawals). */
export function fundContributionsTotal(contributions: ShopFundContribution[]): number {
  return contributions.reduce((sum, contribution) => sum + fundSignedAmount(contribution), 0);
}

export interface FundBalances {
  generalInPiastres: number;
  maintenanceInPiastres: number;
  maintenanceOutPiastres: number;
  generalBalancePiastres: number;
  maintenanceBalancePiastres: number;
  totalBalancePiastres: number;
}

/** Current balances of both support funds from their contribution/withdrawal records. */
export function fundBalances(contributions: ShopFundContribution[]): FundBalances {
  let generalInPiastres = 0;
  let maintenanceInPiastres = 0;
  let maintenanceOutPiastres = 0;
  for (const record of contributions) {
    if (record.direction === "out") {
      maintenanceOutPiastres += record.amountPiastres;
    } else if (fundKindOf(record) === "maintenance") {
      maintenanceInPiastres += record.amountPiastres;
    } else {
      generalInPiastres += record.amountPiastres;
    }
  }
  const generalBalancePiastres = generalInPiastres;
  const maintenanceBalancePiastres = maintenanceInPiastres - maintenanceOutPiastres;
  return {
    generalInPiastres,
    maintenanceInPiastres,
    maintenanceOutPiastres,
    generalBalancePiastres,
    maintenanceBalancePiastres,
    totalBalancePiastres: generalBalancePiastres + maintenanceBalancePiastres,
  };
}

export function profitAfterExpensesAndFund(
  grossProfitPiastres: number,
  expenses: ShopExpense[],
  contributions: ShopFundContribution[],
): number {
  return grossProfitPiastres - shopExpensesTotal(expenses) + fundContributionsTotal(contributions);
}
