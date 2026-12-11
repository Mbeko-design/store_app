import { useEffect, useMemo, useState } from "react";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Field, inputCls } from "../components/Field";
import { Icon } from "../components/Icon";
import { LoadingBlock } from "../components/Skeleton";
import { SummaryCard } from "../components/SummaryCard";
import { useToast } from "../components/Toast";
import { useShopCashOverview } from "../hooks/useShop";
import type { ShopCashProvider } from "../shop";
import {
  createShopCashAccount,
  createShopCashTransfer,
  removeShopCashAccount,
  setShopCashOpeningBalance,
} from "../services/shopCashService";
import { formatDateTime, formatEgp } from "../utils/format";
import { parseAmountInput } from "../validation/money";

const providerLabel: Record<ShopCashProvider, string> = {
  vodafone: "محفظة فودافون كاش",
  instapay: "إنستا باي",
};

function providerForPayment(provider: ShopCashProvider): string {
  return providerLabel[provider];
}

function movementLabel(kind: string, cashDelta: number): string {
  if (kind === "sale") return cashDelta > 0 ? "مبيعات نقدية" : "مبيعات رقمية";
  if (kind === "return") return "مرتجع";
  return kind === "withdraw" ? "سحب من الخزنة" : "إيداع في الخزنة";
}

function parseOpeningAmount(raw: string): number | undefined {
  const normalized = raw
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٬,\s]/g, "")
    .replace(/[٫]/g, ".");
  if (normalized === "0" || normalized === "0.0" || normalized === "0.00") return 0;
  const parsed = parseAmountInput(raw);
  return parsed.ok ? parsed.piastres : undefined;
}

export function ShopCashPage() {
  const overview = useShopCashOverview();
  const toast = useToast();
  const [openingCash, setOpeningCash] = useState("");
  const [openingError, setOpeningError] = useState("");
  const [savingOpening, setSavingOpening] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [accountProvider, setAccountProvider] = useState<ShopCashProvider>("vodafone");
  const [accountPhone, setAccountPhone] = useState("");
  const [accountOpening, setAccountOpening] = useState("0");
  const [accountError, setAccountError] = useState("");
  const [savingAccount, setSavingAccount] = useState(false);
  const [kind, setKind] = useState<"withdraw" | "deposit">("withdraw");
  const [accountId, setAccountId] = useState("");
  const [cashAmount, setCashAmount] = useState("");
  const [accountAmount, setAccountAmount] = useState("");
  const [customerLast4, setCustomerLast4] = useState("");
  const [note, setNote] = useState("");
  const [transferError, setTransferError] = useState("");
  const [savingTransfer, setSavingTransfer] = useState(false);

  useEffect(() => {
    if (overview?.isInitialized) setOpeningCash(String(overview.openingCashPiastres / 100));
    else if (overview) setOpeningCash("");
  }, [overview?.isInitialized, overview?.openingCashPiastres, overview?.cashDate]);

  const activeAccounts = useMemo(
    () => (overview?.accounts ?? []).filter((account) => !account.archivedAtIso),
    [overview?.accounts],
  );
  const totalDigitalBalance = activeAccounts.reduce(
    (sum, account) => sum + (overview?.accountBalances.get(account.id) ?? account.openingBalancePiastres),
    0,
  );
  const selectedAccount = activeAccounts.find((account) => account.id === accountId);

  if (!overview) return <LoadingBlock label="جارٍ تحميل إدارة كاش المحل…" />;

  const saveOpening = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingOpening) return;
    const parsed = parseOpeningAmount(openingCash);
    if (parsed === undefined) {
      const error = parseAmountInput(openingCash);
      setOpeningError(error.ok ? "أدخل مبلغًا صحيحًا" : error.error);
      return;
    }

    setSavingOpening(true);
    try {
      await setShopCashOpeningBalance(parsed);
      setOpeningError("");
      toast.success("تم حفظ رصيد الخزنة الافتتاحي");
    } catch (error) {
      console.error("shop cash opening balance save failed:", error);
      toast.error("تعذر حفظ رصيد الخزنة");
    } finally {
      setSavingOpening(false);
    }
  };

  const addAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingAccount) return;
    const parsedOpening = parseOpeningAmount(accountOpening);
    if (parsedOpening === undefined) {
      const error = parseAmountInput(accountOpening);
      setAccountError(error.ok ? "أدخل رصيد بداية صحيحًا" : error.error);
      return;
    }

    setSavingAccount(true);
    try {
      const account = await createShopCashAccount({
        name: accountName,
        provider: accountProvider,
        phone: accountPhone,
        openingBalancePiastres: parsedOpening,
      });
      setAccountId(account.id);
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
      if (accountId === id) setAccountId("");
      toast.success(result === "deleted"
        ? "تم حذف الرقم"
        : "تم إيقاف الرقم مع الاحتفاظ بحركاته السابقة");
    } catch (error) {
      console.error("shop cash account removal failed:", error);
      toast.error("تعذر حذف الرقم");
    }
  };

  const submitTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingTransfer) return;
    const parsedCash = parseAmountInput(cashAmount);
    const parsedAccount = parseAmountInput(accountAmount);
    if (!parsedCash.ok || !parsedAccount.ok) {
      setTransferError(!parsedCash.ok ? parsedCash.error : !parsedAccount.ok ? parsedAccount.error : "");
      return;
    }

    setSavingTransfer(true);
    try {
      await createShopCashTransfer({
        kind,
        accountId,
        cashAmountPiastres: parsedCash.piastres,
        accountAmountPiastres: parsedAccount.piastres,
        customerLast4,
        note,
      });
      setCashAmount("");
      setAccountAmount("");
      setCustomerLast4("");
      setNote("");
      setTransferError("");
      toast.success(kind === "withdraw" ? "تم تسجيل السحب" : "تم تسجيل الإيداع");
    } catch (error) {
      if (error instanceof Error && error.message === "shop_cash_not_initialized") {
        setTransferError("أدخل رصيد الخزنة الافتتاحي أولًا");
      } else if (error instanceof Error && error.message === "shop_cash_account_unavailable") {
        setTransferError("اختر رقمًا فعالًا");
      } else if (error instanceof Error && error.message === "insufficient_shop_cash") {
        setTransferError("رصيد النقدية في الخزنة لا يكفي لهذا السحب");
      } else if (error instanceof Error && error.message === "insufficient_account_balance") {
        setTransferError("رصيد الرقم لا يكفي لهذا الإيداع");
      } else if (error instanceof Error && error.message === "invalid_customer_last4") {
        setTransferError("أدخل آخر 4 أرقام من رقم العميل");
      } else {
        console.error("shop cash transfer save failed:", error);
        setTransferError("تعذر تسجيل العملية؛ تأكد من صحة البيانات");
      }
    } finally {
      setSavingTransfer(false);
    }
  };

  return (
    <div className="space-y-5">
      <section aria-label="أرصدة المحل" className="grid gap-4 sm:grid-cols-2">
        <SummaryCard
          label="النقد في الخزنة"
          amount={formatEgp(overview.cashBalancePiastres)}
          tone={overview.cashBalancePiastres < 0 ? "neg" : "cash"}
          icon="wallet"
          sub={overview.isInitialized ? "رصيد بداية اليوم + مبيعات اليوم − المرتجعات والسحوبات + الإيداعات" : "أدخل رصيد بداية اليوم لبدء المتابعة"}
        />
        <SummaryCard
          label="أرصدة الأرقام الفعالة"
          amount={formatEgp(totalDigitalBalance)}
          tone="brand"
          icon="phone"
          sub={`${activeAccounts.length} رقم مسجل`}
        />
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <form onSubmit={saveOpening} className="space-y-3 rounded-lg border border-line bg-card p-4">
          <h2 className="font-extrabold">رصيد الخزنة في بداية اليوم</h2>
          <p className="text-sm text-ink-3">
            أدخل النقد الموجود فعليًا عند بداية اليوم. مبيعات الأيام السابقة والمصروفات لا تُضاف هنا.
          </p>
          <Field label={`المبلغ الموجود في الخزنة · ${overview.cashDate}`} htmlFor="shop-cash-opening" error={openingError} required>
            <input id="shop-cash-opening" value={openingCash} onChange={(event) => setOpeningCash(event.target.value)} inputMode="decimal" className={inputCls} placeholder="جنيه" />
          </Field>
          <Button type="submit" loading={savingOpening}>
            {overview.isInitialized ? "تحديث رصيد بداية اليوم" : "بدء متابعة اليوم"}
          </Button>
        </form>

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
      </section>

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
                  <p className="font-bold">{account.name} · {providerForPayment(account.provider)}</p>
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

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <form onSubmit={submitTransfer} className="space-y-3 rounded-lg border border-line bg-card p-4">
          <h2 className="font-extrabold">تسجيل سحب أو إيداع</h2>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="نوع العملية">
            <button type="button" aria-pressed={kind === "withdraw"} onClick={() => setKind("withdraw")} className={`h-10 rounded-md border font-bold ${kind === "withdraw" ? "border-brand bg-brand/8 text-brand" : "border-line"}`}>سحب</button>
            <button type="button" aria-pressed={kind === "deposit"} onClick={() => setKind("deposit")} className={`h-10 rounded-md border font-bold ${kind === "deposit" ? "border-brand bg-brand/8 text-brand" : "border-line"}`}>إيداع</button>
          </div>
          <p className="text-sm text-ink-3">
            {kind === "withdraw"
              ? "السحب: تعطي العميل نقدًا ويحوّل إلى رقم المحل."
              : "الإيداع: تستلم نقدًا وتحول للعميل من رقم المحل."}
          </p>
          <Field label="الرقم الذي استقبل/أرسل التحويل" htmlFor="shop-cash-transfer-account" required>
            <select id="shop-cash-transfer-account" value={accountId} onChange={(event) => setAccountId(event.target.value)} className={inputCls}>
              <option value="">اختر رقم المحل</option>
              {activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {providerForPayment(account.provider)} · {account.phone}</option>)}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={kind === "withdraw" ? "النقد الذي استلمه العميل" : "النقد الذي استلمه المحل"} htmlFor="shop-cash-transfer-cash" required>
              <input id="shop-cash-transfer-cash" value={cashAmount} onChange={(event) => setCashAmount(event.target.value)} inputMode="decimal" className={inputCls} placeholder="جنيه" />
            </Field>
            <Field label={kind === "withdraw" ? "المبلغ الذي وصل لرقم المحل" : "المبلغ المحول للعميل"} htmlFor="shop-cash-transfer-account-amount" required>
              <input id="shop-cash-transfer-account-amount" value={accountAmount} onChange={(event) => setAccountAmount(event.target.value)} inputMode="decimal" className={inputCls} placeholder="جنيه" />
            </Field>
          </div>
          <Field label="آخر 4 أرقام من رقم العميل" htmlFor="shop-cash-customer-last4" required>
            <input id="shop-cash-customer-last4" value={customerLast4} onChange={(event) => setCustomerLast4(event.target.value)} maxLength={4} inputMode="numeric" dir="ltr" className={inputCls} placeholder="XXXX" />
          </Field>
          <Field label="ملاحظة (اختياري)" htmlFor="shop-cash-transfer-note">
            <input id="shop-cash-transfer-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} className={inputCls} />
          </Field>
          {transferError && <p role="alert" className="text-sm font-bold text-neg">{transferError}</p>}
          <Button type="submit" loading={savingTransfer} disabled={!overview.isInitialized || activeAccounts.length === 0}>
            حفظ {kind === "withdraw" ? "السحب" : "الإيداع"}
          </Button>
        </form>

        <div className="space-y-3">
          <h2 className="text-lg font-extrabold">تفاصيل الحركات</h2>
          {overview.moves.length === 0 ? (
            <EmptyState icon="table" title="لا توجد حركات بعد" description="ستظهر هنا مبيعات النقد، المبيعات الرقمية، والسحب والإيداع." />
          ) : (
            <ul className="max-h-[36rem] divide-y divide-line overflow-y-auto rounded-lg border border-line bg-card">
              {overview.moves.map((move) => {
                const account = overview.accounts.find((item) => item.id === move.accountId);
                return (
                  <li key={move.id} className="space-y-1 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-bold">{movementLabel(move.kind, move.cashDeltaPiastres)}{account ? ` · ${account.name}` : ""}</p>
                      <time className="text-xs text-ink-3">{formatDateTime(move.createdAtIso)}</time>
                    </div>
                    <div className="flex flex-wrap gap-x-4 text-sm">
                      {move.cashDeltaPiastres !== 0 && <span>الخزنة: <b className="bidi">{move.cashDeltaPiastres > 0 ? "+" : "−"}{formatEgp(Math.abs(move.cashDeltaPiastres))}</b></span>}
                      {move.accountId && move.accountDeltaPiastres !== 0 && <span>الرقم: <b className="bidi">{move.accountDeltaPiastres > 0 ? "+" : "−"}{formatEgp(Math.abs(move.accountDeltaPiastres))}</b></span>}
                      {move.customerLast4 && <span>العميل: <b dir="ltr">{move.customerLast4}</b></span>}
                    </div>
                    {move.note && <p className="text-xs text-ink-3">{move.note}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
      {selectedAccount && <span className="sr-only">الرقم المحدد: {selectedAccount.name}</span>}
    </div>
  );
}
