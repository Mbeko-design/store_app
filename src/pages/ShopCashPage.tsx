import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Field, inputCls } from "../components/Field";
import { Icon } from "../components/Icon";
import { LoadingBlock } from "../components/Skeleton";
import { SummaryCard } from "../components/SummaryCard";
import { useToast } from "../components/Toast";
import { useShopCashOverview, useShopDrawerMoves } from "../hooks/useShop";
import {
  drawerSummary,
  type ShopCashProvider,
  type ShopDrawerDirection,
} from "../shop";
import { createShopCashAccount, removeShopCashAccount } from "../services/shopCashService";
import { saveShopDrawerMove } from "../services/shopDrawerService";
import { formatDateTime, formatEgp } from "../utils/format";
import { parseAmountInput } from "../validation/money";

const providerLabel: Record<ShopCashProvider, string> = {
  vodafone: "محفظة فودافون كاش",
  instapay: "إنستا باي",
};

export function ShopCashPage() {
  const toast = useToast();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<"drawer" | "accounts">(
    () => (params.get("tab") === "accounts" ? "accounts" : "drawer"),
  );

  const drawerMoves = useShopDrawerMoves();
  const overview = useShopCashOverview();

  const [direction, setDirection] = useState<ShopDrawerDirection>("in");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [drawerError, setDrawerError] = useState("");
  const [savingDrawer, setSavingDrawer] = useState(false);

  const [accountName, setAccountName] = useState("");
  const [accountProvider, setAccountProvider] = useState<ShopCashProvider>("vodafone");
  const [accountPhone, setAccountPhone] = useState("");
  const [accountOpening, setAccountOpening] = useState("0");
  const [accountError, setAccountError] = useState("");
  const [savingAccount, setSavingAccount] = useState(false);

  const summary = useMemo(() => drawerSummary(drawerMoves ?? []), [drawerMoves]);
  const activeAccounts = useMemo(
    () => (overview?.accounts ?? []).filter((account) => !account.archivedAtIso),
    [overview?.accounts],
  );

  const submitDrawerMove = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingDrawer) return;
    const parsed = parseAmountInput(amount);
    if (!parsed.ok || parsed.piastres <= 0) {
      setDrawerError(parsed.ok ? "أدخل مبلغًا أكبر من صفر" : parsed.error);
      return;
    }
    if (direction === "out" && parsed.piastres > summary.balancePiastres) {
      setDrawerError(`المبلغ أكبر من رصيد الدرج المتاح (${formatEgp(summary.balancePiastres)})`);
      return;
    }

    setSavingDrawer(true);
    try {
      await saveShopDrawerMove({
        direction,
        amountPiastres: parsed.piastres,
        note,
      });
      toast.success(direction === "in"
        ? "تمت إضافة المبلغ إلى درج الكاش"
        : "تم خصم المبلغ من درج الكاش");
      setAmount("");
      setNote("");
      setDrawerError("");
    } catch (error) {
      console.error("drawer move save failed:", error);
      const code = error instanceof Error ? error.message : "";
      if (code === "insufficient_drawer_balance") {
        const message = `المبلغ أكبر من رصيد الدرج المتاح (${formatEgp(summary.balancePiastres)})`;
        setDrawerError(message);
        toast.error(message);
      } else {
        toast.error("تعذر تسجيل حركة الدرج. تأكد من صحة البيانات.");
      }
    } finally {
      setSavingDrawer(false);
    }
  };

  const addAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingAccount) return;
    const parsedOpening = parseAmountInput(accountOpening);
    if (!parsedOpening.ok) {
      setAccountError(parsedOpening.error);
      return;
    }

    setSavingAccount(true);
    try {
      await createShopCashAccount({
        name: accountName,
        provider: accountProvider,
        phone: accountPhone,
        openingBalancePiastres: parsedOpening.piastres,
      });
      setAccountName("");
      setAccountPhone("");
      setAccountOpening("0");
      setAccountError("");
      toast.success("تمت إضافة الرقم ورصيده الافتتاحي");
    } catch (error) {
      if (error instanceof Error && error.message === "invalid_account_name") {
        setAccountError("اكتب اسمًا للرقم بحد أقصى 50 حرفًا");
      } else if (error instanceof Error && error.message === "invalid_account_phone") {
        setAccountError("أدخل رقم موبايل مصري صحيحًا");
      } else if (error instanceof Error && error.message === "duplicate_shop_cash_account") {
        setAccountError("هذا الرقم مضاف بالفعل لنفس الخدمة");
      } else if (error instanceof Error && error.message === "invalid_opening_balance") {
        setAccountError("رصيد البداية غير صالح");
      } else {
        console.error("shop cash account create failed:", error);
        toast.error("تعذر إضافة الرقم");
      }
    } finally {
      setSavingAccount(false);
    }
  };

  const removeAccount = async (id: string) => {
    try {
      const result = await removeShopCashAccount(id);
      toast.success(result === "deleted"
        ? "تم حذف الرقم"
        : "تم إيقاف الرقم مع الاحتفاظ بحركاته السابقة");
    } catch (error) {
      console.error("shop cash account removal failed:", error);
      toast.error("تعذر حذف الرقم");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex rounded-md border border-line bg-page p-1" role="tablist" aria-label="أقسام الخزنة">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "drawer"}
          onClick={() => setTab("drawer")}
          className={`h-10 flex-1 rounded-md px-3 text-sm font-bold transition-colors ${
            tab === "drawer" ? "bg-brand text-white" : "text-ink-2 hover:bg-card"
          }`}
        >
          درج الكاش
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "accounts"}
          onClick={() => setTab("accounts")}
          className={`h-10 flex-1 rounded-md px-3 text-sm font-bold transition-colors ${
            tab === "accounts" ? "bg-brand text-white" : "text-ink-2 hover:bg-card"
          }`}
        >
          أرقام المحل
        </button>
      </div>

      {tab === "drawer" ? (
        !drawerMoves ? (
          <LoadingBlock label="جارٍ تحميل درج الكاش…" />
        ) : (
          <>
            <p className="text-sm text-ink-3">
              درج الكاش والرصيد منفصل تمامًا عن المبيعات والصيانة؛ سجّل الدواخل (فلوس تُضاف للدرج)
              والخوارج (فلوس تُطرح من الدرج) مع ملاحظة اختيارية.
            </p>

            <section aria-label="ملخص درج الكاش" className="grid gap-4 sm:grid-cols-3">
              <SummaryCard
                label="رصيد الدرج"
                amount={formatEgp(summary.balancePiastres)}
                tone={summary.balancePiastres < 0 ? "neg" : "cash"}
                icon="wallet"
                sub="إجمالي الدواخل − إجمالي الخوارج"
              />
              <SummaryCard
                label="الدواخل"
                amount={formatEgp(summary.inTotalPiastres)}
                tone="pos"
                icon="plus"
                sub="فلوس تمت إضافتها للدرج"
              />
              <SummaryCard
                label="الخوارج"
                amount={formatEgp(summary.outTotalPiastres)}
                tone="neg"
                icon="arrowDown"
                sub="فلوس تم طرحها من الدرج"
              />
            </section>

            <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              <form onSubmit={submitDrawerMove} noValidate className="space-y-4 rounded-lg border border-line bg-card p-4 shadow-card">
                <h2 className="font-extrabold">تسجيل حركة في الدرج</h2>
                <div>
                  <p className="mb-1.5 text-sm font-bold">نوع الحركة</p>
                  <div role="group" aria-label="نوع حركة الدرج" className="flex rounded-md border border-line bg-page p-1">
                    <button
                      type="button"
                      aria-pressed={direction === "in"}
                      onClick={() => { setDirection("in"); setDrawerError(""); }}
                      className={`h-10 flex-1 rounded-md px-3 text-sm font-bold transition-colors ${
                        direction === "in" ? "bg-brand text-white" : "text-ink-2 hover:bg-card"
                      }`}
                    >
                      دواخل
                    </button>
                    <button
                      type="button"
                      aria-pressed={direction === "out"}
                      onClick={() => { setDirection("out"); setDrawerError(""); }}
                      className={`h-10 flex-1 rounded-md px-3 text-sm font-bold transition-colors ${
                        direction === "out" ? "bg-brand text-white" : "text-ink-2 hover:bg-card"
                      }`}
                    >
                      خوارج
                    </button>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-ink-3">
                    {direction === "in"
                      ? "دواخل: فلوس بتتم إضافتها لرصيد الدرج."
                      : `خوارج: فلوس بتتم طرحها من الدرج · المتاح حاليًا ${formatEgp(summary.balancePiastres)}`}
                  </p>
                </div>
                <Field label="المبلغ بالجنيه" htmlFor="drawer-amount" error={drawerError} required>
                  <input
                    id="drawer-amount"
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(event) => { setAmount(event.target.value); setDrawerError(""); }}
                    className={inputCls}
                    placeholder="مثال: 100"
                  />
                </Field>
                <Field label="ملاحظة (اختياري)" htmlFor="drawer-note">
                  <input
                    id="drawer-note"
                    value={note}
                    maxLength={200}
                    onChange={(event) => setNote(event.target.value)}
                    className={inputCls}
                    placeholder="اكتب أي ملاحظة عن الحركة"
                  />
                </Field>
                <Button type="submit" variant={direction === "in" ? "secondary" : "primary"} loading={savingDrawer}>
                  {direction === "in" ? "إضافة للدرج" : "خصم من الدرج"}
                </Button>
              </form>

              <section aria-labelledby="drawer-history-heading" className="space-y-3">
                <h2 id="drawer-history-heading" className="text-lg font-extrabold">حركات درج الكاش</h2>
                {drawerMoves.length === 0 ? (
                  <EmptyState
                    icon="wallet"
                    title="لا توجد حركات في الدرج بعد"
                    description="سجّل أول حركة دواخل أو خوارج من النموذج المجاور."
                  />
                ) : (
                  <ul className="max-h-[36rem] divide-y divide-line overflow-y-auto rounded-lg border border-line bg-card">
                    {drawerMoves.map((move) => {
                      const isIn = move.direction === "in";
                      return (
                        <li key={move.id} className="flex items-start gap-3 p-3">
                          <span
                            className={`grid size-9 shrink-0 place-items-center rounded-full ${
                              isIn ? "bg-pos/10 text-pos" : "bg-neg/10 text-neg"
                            }`}
                            aria-hidden="true"
                          >
                            <Icon name={isIn ? "plus" : "arrowDown"} size={16} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-bold">
                              {isIn ? "دواخل" : "خوارج"}
                              <span className="mr-1 text-xs font-semibold text-ink-3">
                                · {isIn ? "أُضيفت للدرج" : "طُرحت من الدرج"}
                              </span>
                            </p>
                            <time className="text-xs text-ink-3">{formatDateTime(move.createdAtIso)}</time>
                            {move.note && <p className="mt-1 text-xs text-ink-3">{move.note}</p>}
                          </div>
                          <span className={`bidi shrink-0 font-extrabold ${isIn ? "text-pos" : "text-neg"}`}>
                            {isIn ? "+" : "−"}{formatEgp(move.amountPiastres)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </section>
          </>
        )
      ) : !overview ? (
        <LoadingBlock label="جارٍ تحميل أرقام المحل…" />
      ) : (
        <>
          <p className="text-sm text-ink-3">
            أرقام المحل هنا لاستقبال مدفوعات فودافون كاش وإنستا باي في نقطة البيع، وهي منفصلة عن درج الكاش.
          </p>

          <form onSubmit={addAccount} className="space-y-3 rounded-lg border border-line bg-card p-4">
            <h2 className="font-extrabold">إضافة رقم للمحل</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="اسم الرقم" htmlFor="shop-cash-account-name" required>
                <input id="shop-cash-account-name" value={accountName} onChange={(event) => setAccountName(event.target.value)} maxLength={50} className={inputCls} placeholder="مثال: رقم سعد" />
              </Field>
              <Field label="نوع الرقم" htmlFor="shop-cash-provider">
                <select id="shop-cash-provider" value={accountProvider} onChange={(event) => setAccountProvider(event.target.value as ShopCashProvider)} className={inputCls}>
                  <option value="vodafone">محفظة فودافون كاش</option>
                  <option value="instapay">إنستا باي</option>
                </select>
              </Field>
              <Field label="رقم الموبايل" htmlFor="shop-cash-account-phone" required>
                <input id="shop-cash-account-phone" value={accountPhone} onChange={(event) => setAccountPhone(event.target.value)} inputMode="tel" dir="ltr" className={inputCls} placeholder="01XXXXXXXXX" />
              </Field>
              <Field label="الرصيد الافتتاحي للرقم" htmlFor="shop-cash-account-opening">
                <input id="shop-cash-account-opening" value={accountOpening} onChange={(event) => setAccountOpening(event.target.value)} inputMode="decimal" className={inputCls} />
              </Field>
            </div>
            {accountError && <p role="alert" className="text-sm font-bold text-neg">{accountError}</p>}
            <Button type="submit" loading={savingAccount}><Icon name="plus" size={16} /> إضافة الرقم</Button>
          </form>

          <section className="space-y-3">
            <h2 className="text-lg font-extrabold">أرقام المحل وأرصدتها</h2>
            {activeAccounts.length === 0 ? (
              <EmptyState icon="phone" title="لم تضف أرقامًا بعد" description="أضف رقم فودافون كاش أو إنستا باي لتسجيل التحويلات واستقبال مدفوعات نقطة البيع." />
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {activeAccounts.map((account) => (
                  <li key={account.id} className="flex items-center gap-3 rounded-lg border border-line bg-card p-4">
                    <Icon name="phone" size={20} className="text-brand" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{account.name} · {providerLabel[account.provider]}</p>
                      <p dir="ltr" className="text-start font-mono text-sm text-ink-3">{account.phone}</p>
                      <p className="mt-1 bidi font-extrabold">{formatEgp(overview.accountBalances.get(account.id) ?? account.openingBalancePiastres)}</p>
                    </div>
                    <Button type="button" variant="danger" className="h-9 px-3" onClick={() => void removeAccount(account.id)}>
                      حذف
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
