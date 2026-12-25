import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import {
  capitalBreakdown,
  lowStockRows,
  receiptsInRange,
  returnsInRange,
  salesTotal,
  soldCount,
  soldItems,
  stockTable,
  stockValue,
  todayRange,
  totalPieces,
  type CapitalBreakdown,
  type DiscountCoupon,
  type Product,
  type Receipt,
  type SaleReturn,
  type ShopAsset,
  type ShopExpense,
  type ShopFundContribution,
  type ShopCashAccount,
  type ShopDrawerMove,
  type SoldItem,
  type StockRow,
  type Supplier,
  type SupplierInvoice,
  type SupplierPayment,
  type SupplierReturn,
} from "../shop";
import { listAssets } from "../services/assetsService";
import { listProducts } from "../services/productsService";
import { allStockMoves, listReceipts } from "../services/receiptsService";
import { listReturns } from "../services/returnsService";
import { listSupplierInvoices, listSupplierReturns } from "../services/supplierInvoicesService";
import { listSuppliers, listSupplierPayments } from "../services/suppliersService";
import { listDiscountCoupons } from "../services/discountCouponsService";
import { listFundContributions, listShopExpenses } from "../services/shopFinanceService";
import { getShopCashOverview, listShopCashAccounts, type ShopCashOverview } from "../services/shopCashService";
import { listShopDrawerMoves } from "../services/shopDrawerService";

/**
 * Shop data hooks — glue between IndexedDB and the PURE shop module.
 * Same rule as useLedger: math happens once here, components get results.
 */

export function useProducts(): Product[] | undefined {
  return useLiveQuery(() => listProducts(), []);
}

export function useArchivedProducts(): Product[] | undefined {
  return useLiveQuery(() => listProducts(true).then((products) => products.filter((product) => product.archivedAtIso)), []);
}

/** Fixed equipment (رأس المال الثابت) — ماسح باركود, طابعة… */
export function useAssets(): ShopAsset[] | undefined {
  return useLiveQuery(() => listAssets(), []);
}

export function useReceipts(): Receipt[] | undefined {
  return useLiveQuery(() => listReceipts(), []);
}

export function useReturns(): SaleReturn[] | undefined {
  return useLiveQuery(() => listReturns(), []);
}

export function useSupplierInvoices(): SupplierInvoice[] | undefined {
  return useLiveQuery(() => listSupplierInvoices(), []);
}

export function useSuppliers(): Supplier[] | undefined {
  return useLiveQuery(() => listSuppliers(), []);
}

export function useSupplierPayments(): SupplierPayment[] | undefined {
  return useLiveQuery(() => listSupplierPayments(), []);
}

export function useDiscountCoupons(): DiscountCoupon[] | undefined {
  return useLiveQuery(() => listDiscountCoupons(), []);
}

export function useShopCashAccounts(includeArchived = false): ShopCashAccount[] | undefined {
  return useLiveQuery(() => listShopCashAccounts(includeArchived), [includeArchived]);
}

export function useShopDrawerMoves(): ShopDrawerMove[] | undefined {
  return useLiveQuery(() => listShopDrawerMoves(), []);
}

function localDateKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function useShopCashOverview(): ShopCashOverview | undefined {
  const [today, setToday] = useState(() => localDateKey(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentDay = localDateKey(new Date());
      setToday((previous) => previous === currentDay ? previous : currentDay);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return useLiveQuery(() => getShopCashOverview(), [today]);
}

export interface ShopView {
  /** All products, including archived ones, for historic sale cost estimates. */
  products: Product[];
  /** Products with derived stock + status. */
  rows: StockRow[];
  receipts: Receipt[]; // newest first
  returns: SaleReturn[]; // newest first
  supplierInvoices: SupplierInvoice[]; // newest first
  suppliers: Supplier[];
  supplierPayments: SupplierPayment[]; // newest first
  supplierReturns: SupplierReturn[]; // newest first
  expenses: ShopExpense[]; // newest first
  fundContributions: ShopFundContribution[]; // newest first
  cashAccounts: ShopCashAccount[];
  sold: SoldItem[]; // aggregated, qty desc
  low: StockRow[]; // نفد / منخفض
  assets: ShopAsset[]; // fixed equipment
  capital: CapitalBreakdown; // رأس المال (تكلفة المخزون + معدات)
  totals: {
    salesAll: number;
    salesToday: number;
    receiptsToday: number;
    piecesToday: number;
    pieces: number;
    stockValue: number;
    products: number;
    receipts: number;
  };
}

export function useShopView(): ShopView | undefined {
  const data = useLiveQuery(async () => {
    const [products, receipts, returns, moves, assets, supplierInvoices, suppliers, supplierPayments, supplierReturns, expenses, fundContributions, cashAccounts] = await Promise.all([
      listProducts(true),
      listReceipts(),
      listReturns(),
      allStockMoves(),
      listAssets(),
      listSupplierInvoices(),
      listSuppliers(),
      listSupplierPayments(),
      listSupplierReturns(),
      listShopExpenses(),
      listFundContributions(),
      listShopCashAccounts(true),
    ]);
    return {
      products,
      receipts,
      returns,
      moves,
      assets,
      supplierInvoices,
      suppliers,
      supplierPayments,
      supplierReturns,
      expenses,
      fundContributions,
      cashAccounts,
    };
  }, []);

  return useMemo(() => {
    if (!data) return undefined;
    const activeProducts = data.products.filter((product) => !product.archivedAtIso);
    const rows = stockTable(activeProducts, data.moves);
    const { start, end } = todayRange();
    const todays = receiptsInRange(data.receipts, start, end);
    const todaysReturns = returnsInRange(data.returns, start, end);
    return {
      rows,
      products: data.products,
      receipts: data.receipts,
      returns: data.returns,
      supplierInvoices: data.supplierInvoices,
      suppliers: data.suppliers,
      supplierPayments: data.supplierPayments,
      supplierReturns: data.supplierReturns,
      expenses: data.expenses,
      fundContributions: data.fundContributions,
      cashAccounts: data.cashAccounts,
      sold: soldItems(data.receipts, data.returns),
      low: lowStockRows(rows),
      assets: data.assets,
      capital: capitalBreakdown(rows, data.assets),
      totals: {
        salesAll: salesTotal(data.receipts, data.returns),
        salesToday: salesTotal(todays, todaysReturns),
        receiptsToday: todays.length,
        piecesToday: soldCount(todays),
        pieces: totalPieces(rows),
        stockValue: stockValue(rows),
        products: activeProducts.length,
        receipts: data.receipts.length,
      },
    };
  }, [data]);
}
