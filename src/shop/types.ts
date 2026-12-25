/**
 * Shop management domain (phone shop) — SEPARATE from the money ledger:
 * products / receipts / stock. Never touches the money ledger accounts or operations.
 * All money values are integer piastres (same rule as the accounting module).
 */

export type PaymentMethod = "cash" | "vodafone" | "instapay";

/** "in" = stock-in (registration / supplier), "sale" = receipt line, "adjust" = correction (signed). */
export type StockMoveType = "in" | "sale" | "return" | "adjust";

export const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "vodafone", "instapay"] as const;

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: "نقدًا",
  vodafone: "فودافون كاش",
  instapay: "إنستا باي",
};

export type ShopCashProvider = "vodafone" | "instapay";

export interface ShopCashAccount {
  id: string;
  name: string;
  provider: ShopCashProvider;
  phone: string;
  openingBalancePiastres: number;
  createdAtIso: string;
  archivedAtIso?: string;
}

export type ShopCashMoveKind = "sale" | "return" | "withdraw" | "deposit";

export type ShopDrawerDirection = "in" | "out";

/**
 * Manual movement on the standalone cash drawer (درج الكاش والرصيد).
 * Independent from sales, returns, and support funds.
 */
export interface ShopDrawerMove {
  id: string;
  direction: ShopDrawerDirection;
  amountPiastres: number;
  note?: string;
  createdAtIso: string;
}

/** Cashbox and wallet deltas are signed so every operation has one auditable balance effect. */
export interface ShopCashMove {
  id: string;
  kind: ShopCashMoveKind;
  cashDeltaPiastres: number;
  accountId?: string;
  accountDeltaPiastres: number;
  receiptId?: string;
  returnId?: string;
  customerLast4?: string;
  note?: string;
  createdAtIso: string;
}

/** Supplier (مورد) — optional owner grouping for products; products may have no supplier. */
export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  note?: string;
  createdAtIso: string;
}

/** A supplier payment actually paid on its createdAt date — deducted from the daily drawer. */
export interface SupplierPayment {
  id: string;
  supplierId: string;
  invoiceId?: string;
  amountPiastres: number;
  note?: string;
  createdAtIso: string;
}

/** Catalog row — the product itself. Stock is derived from StockMoves, never stored here. */
export interface Product {
  id: string;
  barcode: string; // unique, scanned via the USB barcode scanner
  name: string;
  pricePiastres: number; // sell price — the ONLY price POS shows
  costPiastres?: number; // wholesale price (سعر الجملة) — capital tracking only; missing → 0 (old rows)
  /** Optional supplier grouping; products without a supplier are valid. */
  supplierId?: string;
  createdAtIso: string;
  archivedAtIso?: string;
}

/** Fixed equipment/assets (رأس المال الثابت): barcode scanner, printer, shelves… */
export interface ShopAsset {
  id: string;
  name: string;
  pricePiastres: number; // what it cost when bought
  owner: AssetOwner;
  note?: string;
  createdAtIso: string;
}

export type AssetOwner = "fouad" | "saad";

/** One line of a receipt. Name, price, barcode, and cost are sale-time snapshots. */
export interface ReceiptLine {
  productId: string;
  barcode: string;
  name: string;
  pricePiastres: number;
  costPiastres?: number;
  qty: number;
}

export interface Receipt {
  id: string;
  number: number; // sequential receipt number (1, 2, 3 …)
  lines: ReceiptLine[];
  /** Sale total before discounts. Missing on legacy receipts; treat totalPiastres as subtotal. */
  subtotalPiastres?: number;
  /** Legacy fields retained only so existing receipts/backups remain readable. */
  /** @deprecated New receipts use a fixed discount amount and never store a code. */
  discountCode?: string;
  /** @deprecated New receipts use a fixed discount amount. */
  discountPercent?: number;
  discountPiastres?: number;
  couponId?: string;
  couponCode?: string;
  couponStore?: CouponStore;
  note?: string;
  updatedAtIso?: string;
  totalPiastres: number; // final total after discount
  paymentMethod: PaymentMethod;
  cashAccountId?: string;
  createdAtIso: string;
}

export interface ReturnLine {
  productId: string;
  barcode: string;
  name: string;
  pricePiastres: number;
  costPiastres?: number;
  qty: number;
  /** Receipt discount allocated to this returned quantity. */
  discountPiastres?: number;
}

export interface SaleReturn {
  id: string;
  number: number;
  /** Missing only on legacy returns created before source-receipt selection was required. */
  receiptId?: string;
  /** Excluded from financial reports while retained for audit and stock history. */
  voidedAtIso?: string;
  voidReason?: string;
  lines: ReturnLine[];
  totalPiastres: number;
  paymentMethod: PaymentMethod;
  cashAccountId?: string;
  note?: string;
  createdAtIso: string;
}

export interface StockMove {
  id: string;
  productId: string;
  type: StockMoveType;
  /** in/sale/return: positive; adjust: signed correction. */
  qty: number;
  /** Receipt or return that produced this move (audit trail). */
  refReceiptId?: string;
  refReturnId?: string;
  refSupplierInvoiceId?: string;
  refSupplierReturnId?: string;
  supplierName?: string;
  note?: string;
  createdAtIso: string;
}

/** A purchase invoice received from a supplier. */
export interface SupplierInvoiceLine {
  productId: string;
  name: string;
  barcode: string;
  qty: number;
  unitCostPiastres: number;
  lineTotalPiastres: number;
}

export interface SupplierInvoice {
  id: string;
  number: number;
  /** Linked supplier row; missing only on legacy data before supplier pages. */
  supplierId?: string;
  supplierName: string;
  reference?: string;
  /** Optional deferred-payment due date (paid after a period). */
  dueDateIso?: string;
  lines: SupplierInvoiceLine[];
  totalPiastres: number;
  /** Cumulative value of goods returned to the supplier from this invoice. */
  returnedPiastres?: number;
  paidPiastres: number;
  /**
   * total − returned − paid. Negative means the supplier owes us a credit
   * (the returned value exceeded the unpaid balance).
   */
  remainingPiastres: number;
  createdAtIso: string;
}

/** Goods returned from a supplier invoice to the supplier (stock out, capital down, payable down). */
export interface SupplierReturn {
  id: string;
  number: number;
  invoiceId: string;
  supplierId?: string;
  supplierName: string;
  lines: SupplierInvoiceLine[];
  totalPiastres: number;
  note?: string;
  createdAtIso: string;
}

export type ShopExpenseCategory = "fouad" | "saad" | "shop";

export interface ShopExpense {
  id: string;
  description: string;
  category: ShopExpenseCategory;
  amountPiastres: number;
  note?: string;
  createdAtIso: string;
}

export type ShopFundKind = "general" | "maintenance";
export type ShopFundDirection = "in" | "out";

export const FUND_KIND_LABEL: Record<ShopFundKind, string> = {
  general: "دعم الصندوق",
  maintenance: "دعم الصيانة",
};

/** A movement on one of the shop support funds. Legacy records (no fund/direction) are general "in". */
export interface ShopFundContribution {
  id: string;
  description: string;
  amountPiastres: number;
  /** Which support fund: دعم الصندوق (general) or دعم الصيانة (maintenance). */
  fund?: ShopFundKind;
  /** "in" = paid into the fund (default); "out" = withdrawn from دعم الصيانة to buy products. */
  direction?: ShopFundDirection;
  note?: string;
  createdAtIso: string;
}

export type CouponStore = "alban_sharaf" | "mr_giny";
export type CouponStatus = "available" | "redeemed";

interface DiscountCouponBase {
  id: string;
  batchId: string;
  code: string;
  store: CouponStore;
  status: CouponStatus;
  createdAtIso: string;
  redeemedAtIso?: string;
  redeemedReceiptId?: string;
}

export type DiscountCoupon = DiscountCouponBase & (
  | { discountType: "fixed"; discountPiastres: number }
  | { discountType: "percent"; discountPercent: number }
);

export const COUPON_STORE_LABEL: Record<CouponStore, string> = {
  alban_sharaf: "البان شرف",
  mr_giny: "مستر جنيه",
};

/** Stock status — icon + word in the UI, never color alone. */
export type StockStatus = "out" | "low" | "ok";

/** Products at or below this count are flagged "منخفض" (0 is "نفد"). */
export const LOW_STOCK_THRESHOLD = 5;

/** A cart line while building a receipt (same shape as ReceiptLine). */
export type CartLine = ReceiptLine;
