import { useMemo, useState } from "react";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Field, inputCls } from "../components/Field";
import { Icon } from "../components/Icon";
import { LoadingBlock, SkeletonList } from "../components/Skeleton";
import { SummaryCard } from "../components/SummaryCard";
import { useToast } from "../components/Toast";
import { useLoading } from "../hooks/useData";
import { useShopView } from "../hooks/useShop";
import {
  FUND_KIND_LABEL,
  fundBalances,
  fundKindOf,
  profitAfterExpensesAndFund,
  salesProfit,
  shopExpensesByCategory,
  shopExpensesTotal,
  todayRange,
  type ShopExpenseCategory,
  type ShopFundKind,
} from "../shop";
import { localMonthRange } from "../utils/dates";
import { formatDateTime, formatEgp } from "../utils/format";
import { parseAmountInput } from "../validation/money";
import { saveFundContribution, saveShopExpense } from "../services/shopFinanceService";

type Period = "today" | "month" | "all";

const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "today", label: "اليوم" },
  { id: "month", label: "هذا الشهر" },
  { id: "all", label: "الكل" },
];

const CATEGORY_LABELS: Record<ShopExpenseCategory, string> = {
  fouad: "فؤاد",
  saad: "سعد",
  shop: "المحل",
};

const FUND_DEFAULT_DESCRIPTION: Record<ShopFundKind, Record<"in" | "out", string>> = {
  general: {
    in: "دعم صندوق التوريد",
    out: "دعم صندوق التوريد",
  },
  maintenance: {
    in: "دعم الصيانة للصندوق",
    out: "سحب من دعم الصيانة لشراء منتجات",
  },
};

function recordsInPeriod<T extends { createdAtIso: string }>(records: T[], period: Period): T[] {
  if (period === "all") return records;
  const { start, end } = period === "today" ? todayRange() : localMonthRange();
  return records.filter((record) => {
    const time = Date.parse(record.createdAtIso);
    return time >= start.getTime() && time < end.getTime();
  });
}

export function ExpensesPage() {
  const view = useShopView();
  const loading = useLoading(view);
  const toast = useToast();
  const [period, setPeriod] = useState<Period>("month");
  const [category, setCategory] = useState<ShopExpenseCategory | "all">("all");

  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseCategory, setExpenseCategory] = useState<ShopExpenseCategory>("shop");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseNote, setExpenseNote] = useState("");
  const [expenseError, setExpenseError] = useState("");
  const [savingExpense, setSavingExpense] = useState(false);

  const [fundKind, setFundKind] = useState<ShopFundKind>("general");
  const [fundDirection, setFundDirection] = useState<"in" | "out">("in");
  const [fundDescription, setFundDescription] = useState(FUND_DEFAULT_DESCRIPTION.general.in);
  const [fundAmount, setFundAmount] = useState("");
  const [fundNote, setFundNote] = useState("");
  const [fundError, setFundError] = useState("");
  const [savingFund, setSavingFund] = useState(false);

  const expenses = useMemo(
    () => recordsInPeriod(view?.expenses ?? [], period),
    [view, period],
  );
  const contributions = useMemo(
    () => recordsInPeriod(view?.fundContributions ?? [], period),
    [view, period],
  );
  const visibleExpenses = useMemo(
    () => category === "all" ? expenses : expenses.filter((item) => item.category === category),
    [expenses, category],
  );
  const categoryTotals = shopExpensesByCategory(expenses);

  const periodReceipts = useMemo(
    () => recordsInPeriod(view?.receipts ?? [], period),
    [view, period],
  );
  const periodReturns = useMemo(
    () => recordsInPeriod(view?.returns ?? [], period),
    [view, period],
  );
  const grossProfit = salesProfit(periodReceipts, view?.products ?? [], periodReturns).profitPiastres;
  const expenseTotal = shopExpensesTotal(expenses);
  const netProfit = profitAfterExpensesAndFund(grossProfit, expenses, contributions);
  const periodFundBalances = fundBalances(contributions);
  const allFundBalances = fundBalances(view?.fundContributions ?? []);
  const generalContributions = contributions.filter((record) => fundKindOf(record) === "general");
  const maintenanceContributions = contributions.filter((record) => fundKindOf(record) === "maintenance");
  const isFundWithdraw = fundKind === "maintenance" && fundDirection === "out";
  const selectFundKind = (kind: ShopFundKind) => {
    const direction = kind === "maintenance" ? fundDirection : "in";
    setFundKind(kind);
    setFundDirection(direction);
    setFundDescription(FUND_DEFAULT_DESCRIPTION[kind][direction]);
    setFundError("");
  };
  const selectFundDirection = (direction: "in" | "out") => {
    setFundDirection(direction);
    setFundDescription(FUND_DEFAULT_DESCRIPTION.maintenance[direction]);
    setFundError("");
  };

  const submitExpense = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingExpense) return;
    const parsedAmount = parseAmountInput(expenseAmount);
    if (!parsedAmount.ok || parsedAmount.piastres <= 0) {
      setExpenseError(parsedAmount.ok ? "أدخل مبلغًا أكبر من صفر" : parsedAmount.error);
      return;
    }

    setSavingExpense(true);
    try {
      await saveShopExpense({
        description: expenseDescription,
        category: expenseCategory,
        amountPiastres: parsedAmount.piastres,
        note: expenseNote,
      });
      toast.success("تم تسجيل المصروف وخصمه من الربح");
      setExpenseDescription("");
      setExpenseAmount("");
      setExpenseNote("");
      setExpenseError("");
    } catch (error) {
      console.error("shop expense save failed:", error);
      toast.error("تعذر تسجيل المصروف. تأكد من صحة البيانات.");
    } finally {
      setSavingExpense(false);
    }
  };

  const submitFund = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingFund) return;
    const parsedAmount = parseAmountInput(fundAmount);
    if (!parsedAmount.ok || parsedAmount.piastres <= 0) {
      setFundError(parsedAmount.ok ? "أدخل مبلغًا أكبر من صفر" : parsedAmount.error);
      return;
    }
    if (isFundWithdraw && parsedAmount.piastres > allFundBalances.maintenanceBalancePiastres) {
      setFundError(
        `المبلغ أكبر من رصيد دعم الصيانة المتاح (${formatEgp(allFundBalances.maintenanceBalancePiastres)})`,
      );
      return;
    }

    setSavingFund(true);
    try {
      await saveFundContribution({
        description: fundDescription,
        amountPiastres: parsedAmount.piastres,
        fund: fundKind,
        direction: isFundWithdraw ? "out" : "in",
        note: fundNote,
      });
      if (isFundWithdraw) {
        toast.success("تم تسجيل السحب من دعم الصيانة لشراء المنتجات");
      } else if (fundKind === "maintenance") {
        toast.success("تم تسجيل دعم الصيانة للصندوق");
      } else {
        toast.success("تم تسجيل دعم الصندوق وإضافته إلى الربح");
      }
      setFundDescription(FUND_DEFAULT_DESCRIPTION[fundKind][isFundWithdraw ? "out" : "in"]);
      setFundAmount("");
      setFundNote("");
      setFundError("");
    } catch (error) {
      console.error("fund contribution save failed:", error);
      const code = error instanceof Error ? error.message : "";
      if (code === "insufficient_fund") {
        const message = `المبلغ أكبر من رصيد دعم الصيانة المتاح (${formatEgp(allFundBalances.maintenanceBalancePiastres)})`;
        setFundError(message);
        toast.error(message);
      } else {
        toast.error("تعذر تسجيل حركة الصندوق. تأكد من صحة البيانات.");
      }
    } finally {
      setSavingFund(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <LoadingBlock label="جارٍ تحميل المصروفات…" />
        <SkeletonList rows={5} />
      </div>
    );
  }
  if (!view) return null;

  const chipCls = (active: boolean) =>
    `h-9 rounded-md px-4 text-sm font-bold transition-colors ${active ? "bg-brand text-white" : "text-ink-2 hover:bg-page"}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold">مصروفات فؤاد وسعد والمحل</h2>
          <p className="mt-1 text-sm text-ink-3">تُخصم المصروفات، ويُضاف دعم الصندوق وصافي دعم الصيانة إلى الربح، وقد يكون الناتج بالسالب.</p>
        </div>
        <div role="group" aria-label="فترة المصروفات" className="flex rounded-md border border-line bg-card p-1">
          {PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={period === item.id}
              onClick={() => setPeriod(item.id)}
              className={chipCls(period === item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <section aria-label="ملخص المصروفات والربح" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <SummaryCard label="الربح الإجمالي" amount={formatEgp(grossProfit)} tone={grossProfit < 0 ? "neg" : "cash"} icon="chart" sub="من المبيعات بعد تكلفة البضاعة المباعة" />
        <SummaryCard label="إجمالي المصروفات" amount={formatEgp(expenseTotal)} tone="neg" icon="wallet" sub={`فؤاد ${formatEgp(categoryTotals.fouad)} · سعد ${formatEgp(categoryTotals.saad)} · المحل ${formatEgp(categoryTotals.shop)}`} />
        <SummaryCard
          label={FUND_KIND_LABEL.general}
          amount={formatEgp(periodFundBalances.generalBalancePiastres)}
          tone="pos"
          icon="plus"
          sub={`يُضاف إلى الربح · الرصيد ${formatEgp(allFundBalances.generalBalancePiastres)}`}
        />
        <SummaryCard
          label={FUND_KIND_LABEL.maintenance}
          amount={formatEgp(periodFundBalances.maintenanceBalancePiastres)}
          tone={periodFundBalances.maintenanceBalancePiastres < 0 ? "neg" : "pos"}
          icon="wallet"
          sub={`إيداع ${formatEgp(periodFundBalances.maintenanceInPiastres)} · سحب ${formatEgp(periodFundBalances.maintenanceOutPiastres)} · الرصيد ${formatEgp(allFundBalances.maintenanceBalancePiastres)}`}
        />
        <SummaryCard label="الربح بعد المصروفات والدعم" amount={formatEgp(netProfit)} tone={netProfit < 0 ? "neg" : "cash"} icon="wallet" sub="الربح الإجمالي − المصروفات + دعم الصندوق + صافي دعم الصيانة" />
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <form onSubmit={submitExpense} noValidate className="space-y-4 rounded-lg border border-line bg-card p-4 shadow-card">
          <h3 className="flex items-center gap-2 font-extrabold">
            <Icon name="wallet" size={18} />
            تسجيل مصروف
          </h3>
          <Field label="بيان المصروف" htmlFor="shop-expense-description" required>
            <input id="shop-expense-description" value={expenseDescription} maxLength={80} onChange={(event) => { setExpenseDescription(event.target.value); setExpenseError(""); }} placeholder="مثال: مواصلات أو فاتورة كهرباء" className={inputCls} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="يخص" htmlFor="shop-expense-category">
              <select
                id="shop-expense-category"
                value={expenseCategory}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "fouad" || value === "saad" || value === "shop") setExpenseCategory(value);
                }}
                className={inputCls}
              >
                <option value="fouad">فؤاد</option>
                <option value="saad">سعد</option>
                <option value="shop">المحل</option>
              </select>
            </Field>
            <Field label="المبلغ بالجنيه" htmlFor="shop-expense-amount" error={expenseError} required>
              <input id="shop-expense-amount" type="text" inputMode="decimal" value={expenseAmount} onChange={(event) => { setExpenseAmount(event.target.value); setExpenseError(""); }} className={inputCls} />
            </Field>
          </div>
          <Field label="ملاحظة (اختياري)" htmlFor="shop-expense-note">
            <input id="shop-expense-note" value={expenseNote} maxLength={200} onChange={(event) => setExpenseNote(event.target.value)} className={inputCls} />
          </Field>
          <Button type="submit" variant="primary" loading={savingExpense}>
            تسجيل المصروف
          </Button>
        </form>

        <form onSubmit={submitFund} noValidate className="space-y-4 rounded-lg border border-line bg-card p-4 shadow-card">
          <h3 className="flex items-center gap-2 font-extrabold">
            <Icon name={isFundWithdraw ? "wallet" : "plus"} size={18} />
            {isFundWithdraw ? "سحب من دعم الصيانة" : "إضافة دعم للصندوق"}
          </h3>
          <div>
            <p className="mb-1.5 text-sm font-bold">الصندوق</p>
            <div role="group" aria-label="اختيار الصندوق" className="flex rounded-md border border-line bg-page p-1">
              {(["general", "maintenance"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={fundKind === kind}
                  onClick={() => selectFundKind(kind)}
                  className={`h-9 flex-1 rounded-md px-3 text-sm font-bold transition-colors ${
                    fundKind === kind ? "bg-brand text-white" : "text-ink-2 hover:bg-card"
                  }`}
                >
                  {FUND_KIND_LABEL[kind]}
                </button>
              ))}
            </div>
          </div>
          {fundKind === "maintenance" && (
            <div>
              <p className="mb-1.5 text-sm font-bold">نوع الحركة</p>
              <div role="group" aria-label="نوع حركة دعم الصيانة" className="flex rounded-md border border-line bg-page p-1">
                <button
                  type="button"
                  aria-pressed={fundDirection === "in"}
                  onClick={() => selectFundDirection("in")}
                  className={`h-9 flex-1 rounded-md px-3 text-sm font-bold transition-colors ${
                    fundDirection === "in" ? "bg-brand text-white" : "text-ink-2 hover:bg-card"
                  }`}
                >
                  دفع للصندوق
                </button>
                <button
                  type="button"
                  aria-pressed={fundDirection === "out"}
                  onClick={() => selectFundDirection("out")}
                  className={`h-9 flex-1 rounded-md px-3 text-sm font-bold transition-colors ${
                    fundDirection === "out" ? "bg-brand text-white" : "text-ink-2 hover:bg-card"
                  }`}
                >
                  سحب لشراء منتجات
                </button>
              </div>
              <p className="mt-2 text-xs font-semibold text-ink-3">
                رصيد دعم الصيانة المتاح:{" "}
                <span className="bidi font-extrabold text-ink-2">{formatEgp(allFundBalances.maintenanceBalancePiastres)}</span>
              </p>
            </div>
          )}
          <Field label={isFundWithdraw ? "بيان السحب" : "بيان الدعم"} htmlFor="fund-description" required>
            <input id="fund-description" value={fundDescription} maxLength={80} onChange={(event) => { setFundDescription(event.target.value); setFundError(""); }} className={inputCls} />
          </Field>
          <Field label="المبلغ بالجنيه" htmlFor="fund-amount" error={fundError} required>
            <input id="fund-amount" type="text" inputMode="decimal" value={fundAmount} onChange={(event) => { setFundAmount(event.target.value); setFundError(""); }} className={inputCls} />
          </Field>
          <Field label="ملاحظة (اختياري)" htmlFor="fund-note">
            <input id="fund-note" value={fundNote} maxLength={200} onChange={(event) => { setFundNote(event.target.value); setFundError(""); }} className={inputCls} />
          </Field>
          <Button type="submit" variant={isFundWithdraw ? "primary" : "secondary"} loading={savingFund}>
            {isFundWithdraw ? "تسجيل السحب" : "إضافة للصندوق"}
          </Button>
        </form>
      </div>

      <section aria-labelledby="shop-expenses-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="shop-expenses-heading" className="text-lg font-extrabold">سجل المصروفات</h3>
          <div role="group" aria-label="تصفية المصروفات" className="flex rounded-md border border-line bg-card p-1">
            {(["all", "fouad", "saad", "shop"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)} className={chipCls(category === value)}>
                {value === "all" ? "الكل" : CATEGORY_LABELS[value]}
              </button>
            ))}
          </div>
        </div>
        {visibleExpenses.length === 0 ? (
          <EmptyState icon="wallet" title="لا توجد مصروفات في هذه الفترة" description="أضف أول مصروف من النموذج أعلاه." />
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {visibleExpenses.map((expense) => (
              <li key={expense.id} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{expense.description} <span className="text-xs font-normal text-ink-3">· {CATEGORY_LABELS[expense.category]}</span></p>
                  <p className="text-xs text-ink-3">{formatDateTime(expense.createdAtIso)}{expense.note ? ` · ${expense.note}` : ""}</p>
                </div>
                <span className="bidi shrink-0 font-extrabold text-neg">−{formatEgp(expense.amountPiastres)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="fund-contributions-heading" className="space-y-3">
        <h3 id="fund-contributions-heading" className="text-lg font-extrabold">سجل دعم الصندوق</h3>
        {generalContributions.length === 0 ? (
          <p className="rounded-lg border border-line bg-card p-4 text-sm text-ink-3">لا توجد إضافات للصندوق في هذه الفترة.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {generalContributions.map((contribution) => (
              <li key={contribution.id} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{contribution.description}</p>
                  <p className="text-xs text-ink-3">{formatDateTime(contribution.createdAtIso)}{contribution.note ? ` · ${contribution.note}` : ""}</p>
                </div>
                <span className="bidi shrink-0 font-extrabold text-pos">+{formatEgp(contribution.amountPiastres)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="maintenance-contributions-heading" className="space-y-3">
        <h3 id="maintenance-contributions-heading" className="text-lg font-extrabold">سجل دعم الصيانة</h3>
        {maintenanceContributions.length === 0 ? (
          <p className="rounded-lg border border-line bg-card p-4 text-sm text-ink-3">لا توجد حركات على دعم الصيانة في هذه الفترة.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {maintenanceContributions.map((contribution) => {
              const isWithdraw = contribution.direction === "out";
              return (
                <li key={contribution.id} className="flex items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">
                      {contribution.description}
                      <span className={`mr-1 text-xs font-bold ${isWithdraw ? "text-neg" : "text-pos"}`}>
                        · {isWithdraw ? "سحب لشراء منتجات" : "دفع للصندوق"}
                      </span>
                    </p>
                    <p className="text-xs text-ink-3">{formatDateTime(contribution.createdAtIso)}{contribution.note ? ` · ${contribution.note}` : ""}</p>
                  </div>
                  <span className={`bidi shrink-0 font-extrabold ${isWithdraw ? "text-neg" : "text-pos"}`}>
                    {isWithdraw ? "−" : "+"}{formatEgp(contribution.amountPiastres)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
