import { describe, expect, it } from "vitest";
import {
  addToCart,
  averageReceipt,
  cartCount,
  cartStockConflict,
  cartTotal,
  dailyDrawer,
  discountForReturnedQuantity,
  lowStockRows,
  PAYMENT_LABEL,
  receiptTotal,
  receiptsByMethod,
  receiptsInRange,
  recentShopInvoices,
  returnableQuantity,
  returnableQuantityForReceipt,
  returnsTotal,
  salesProfit,
  supplierPaymentsTotal,
  fundBalances,
  fundContributionsTotal,
  profitAfterExpensesAndFund,
  shopExpensesByCategory,
  shopExpensesTotal,
  removeLine,
  setLineQty,
  soldCount,
  soldItems,
  salesTotal,
  stockOnHand,
  stockStatus,
  stockTable,
  stockValue,
  todayRange,
  totalPieces,
  assetsTotal,
  capitalBreakdown,
  stockCostValue,
  totalAfterDiscount,
} from "./index";
import type {
  Product,
  Receipt,
  SaleReturn,
  ShopAsset,
  ShopExpense,
  ShopFundContribution,
  StockMove,
  SupplierInvoice,
  SupplierPayment,
} from "./types";

// ---------- fixtures ----------

const p = (id: string, priceEgp = 100, barcode = `BC${id}`, costEgp = 0): Product => ({
  id,
  barcode,
  name: `منتج ${id}`,
  pricePiastres: priceEgp * 100,
  ...(costEgp ? { costPiastres: costEgp * 100 } : {}),
  createdAtIso: "2026-10-01T10:00:00.000Z",
});

let moveSeq = 0;
const move = (productId: string, type: StockMove["type"], qty: number): StockMove => ({
  id: `m${++moveSeq}`,
  productId,
  type,
  qty,
  createdAtIso: "2026-10-01T10:00:00.000Z",
});

const receipt = (
  id: string,
  lines: Array<[productId: string, qty: number, priceEgp: number]>,
  method: "cash" | "vodafone" | "instapay" = "cash",
  iso = "2026-10-02T12:00:00.000Z",
): Receipt => ({
  id,
  number: Number(id.replace(/\D/g, "")),
  lines: lines.map(([productId, qty, priceEgp]) => ({
    productId,
    barcode: `BC${productId}`,
    name: `منتج ${productId}`,
    pricePiastres: priceEgp * 100,
    qty,
  })),
  totalPiastres: lines.reduce((s, [, qty, priceEgp]) => s + qty * priceEgp * 100, 0),
  paymentMethod: method,
  createdAtIso: iso,
});

const saleReturn = (
  id: string,
  lines: Array<[productId: string, qty: number, priceEgp: number, costEgp?: number]>,
  iso = "2026-10-04T12:00:00.000Z",
): SaleReturn => ({
  id,
  number: Number(id.replace(/\D/g, "")),
  lines: lines.map(([productId, qty, priceEgp, costEgp]) => ({
    productId,
    barcode: `BC${productId}`,
    name: `منتج ${productId}`,
    pricePiastres: priceEgp * 100,
    ...(costEgp !== undefined ? { costPiastres: costEgp * 100 } : {}),
    qty,
  })),
  totalPiastres: lines.reduce((sum, [, qty, priceEgp]) => sum + qty * priceEgp * 100, 0),
  paymentMethod: "cash",
  createdAtIso: iso,
});

// ---------- stock ----------

describe("stockOnHand", () => {
  it("starts at 0 with no moves", () => {
    expect(stockOnHand([], "a")).toBe(0);
  });

  it("in − sale + signed adjust", () => {
    const moves = [
      move("a", "in", 10), // stock-in
      move("a", "sale", 3), // sold
      move("a", "adjust", -2), // correction down
      move("a", "in", 5),
      move("b", "in", 99), // other product — ignored
    ];
    expect(stockOnHand(moves, "a")).toBe(10 - 3 - 2 + 5);
  });

  it("returns add their quantities back to stock", () => {
    const moves = [move("a", "in", 5), move("a", "sale", 3), move("a", "return", 1)];
    expect(stockOnHand(moves, "a")).toBe(3);
  });

  it("each move counted exactly once (no double counting)", () => {
    const moves = [move("a", "in", 4), move("a", "sale", 1)];
    const total = stockOnHand(moves, "a");
    expect(total).toBe(3);
    expect(stockOnHand(moves, "a")).toBe(total); // deterministic
  });

  it("goes negative when corrections exceed stock (reported honestly)", () => {
    expect(stockOnHand([move("a", "in", 2), move("a", "adjust", -5)], "a")).toBe(-3);
  });
});

describe("stock status / table / value", () => {
  it("status: 0 → out, ≤5 → low, >5 → ok", () => {
    expect(stockStatus(0)).toBe("out");
    expect(stockStatus(5)).toBe("low");
    expect(stockStatus(6)).toBe("ok");
    expect(stockStatus(-1)).toBe("out");
  });

  it("stockTable derives stock + status per product", () => {
    const rows = stockTable([p("a"), p("b"), p("c")], [move("a", "in", 8), move("b", "in", 2)]);
    expect(rows.map((r) => [r.stock, r.status])).toEqual([
      [8, "ok"],
      [2, "low"],
      [0, "out"],
    ]);
    expect(totalPieces(rows)).toBe(10);
  });

  it("stockValue = Σ price × stock at sell price", () => {
    // a: 8 × 100 EGP, b: 2 × 100 EGP
    const rows = stockTable([p("a", 100), p("b", 100)], [move("a", "in", 8), move("b", "in", 2)]);
    expect(stockValue(rows)).toBe(100_000); // 1,000 EGP in piastres
  });

  it("stockValue never counts negative stock as value", () => {
    const rows = stockTable([p("a", 50)], [move("a", "adjust", -3)]);
    expect(stockValue(rows)).toBe(0);
  });

  it("lowStockRows lists out/low first, lowest stock first", () => {
    const rows = stockTable(
      [p("a"), p("b"), p("c")],
      [move("a", "in", 0), move("b", "in", 3), move("c", "in", 20)],
    );
    const low = lowStockRows(rows);
    expect(low.map((r) => r.product.id)).toEqual(["a", "b"]);
  });
});

// ---------- receipts / sales ----------

describe("receipt totals & aggregates", () => {
  const r1 = receipt("r1", [["a", 2, 100], ["b", 1, 50]], "cash");
  const r2 = receipt("r2", [["a", 1, 100]], "vodafone", "2026-10-03T09:00:00.000Z");

  it("receiptTotal = Σ price × qty", () => {
    expect(receiptTotal(r1.lines)).toBe(2 * 100_00 + 1 * 50_00);
    expect(cartTotal(r1.lines)).toBe(receiptTotal(r1.lines)); // cart uses the same rule
  });

  it("subtracts a fixed discount amount and rejects discounts above the subtotal", () => {
    expect(totalAfterDiscount(10_000, 1_250)).toBe(8_750);
    expect(totalAfterDiscount(10_000, 10_000)).toBe(0);
    expect(() => totalAfterDiscount(10_000, 10_001)).toThrow("invalid_discount");
    expect(() => totalAfterDiscount(10_000, 1.5)).toThrow("invalid_discount");
  });

  it("salesTotal & soldCount & average", () => {
    expect(salesTotal([r1, r2])).toBe(250_00 + 100_00);
    expect(soldCount([r1, r2])).toBe(4);
    expect(averageReceipt([r1, r2])).toBe(Math.round(350_00 / 2));
    expect(averageReceipt([])).toBe(0);
  });

  it("subtracts return value and quantity from sales aggregates without changing older receipts", () => {
    const sold = receipt("r1", [["a", 3, 100]]);
    const returned = saleReturn("return1", [["a", 1, 100]]);
    expect(salesTotal([sold], [returned])).toBe(200_00);
    expect(soldItems([sold], [returned])[0]).toMatchObject({ qty: 2, revenuePiastres: 200_00 });
    expect(returnableQuantity("a", [sold], [returned])).toBe(2);
    expect(returnableQuantity("b", [sold], [])).toBe(0);
  });

  it("allocates receipt discounts to returns and deducts only the returned item's actual profit", () => {
    const discounted = {
      ...receipt("r1", [["a", 2, 100]]),
      subtotalPiastres: 20_000,
      discountPiastres: 2000,
      totalPiastres: 18_000,
      lines: [{
        productId: "a",
        barcode: "BCa",
        name: "منتج a",
        pricePiastres: 10_000,
        costPiastres: 6000,
        qty: 2,
      }],
    };
    const firstDiscount = discountForReturnedQuantity(discounted, "a", 0, 1);
    const nextDiscount = discountForReturnedQuantity(discounted, "a", 1, 1);
    const returned = {
      ...saleReturn("return1", [["a", 1, 100, 60]]),
      receiptId: discounted.id,
      totalPiastres: 9000,
      lines: [{
        productId: "a",
        barcode: "BCa",
        name: "منتج a",
        pricePiastres: 10_000,
        costPiastres: 6000,
        qty: 1,
        discountPiastres: firstDiscount,
      }],
    };

    expect(firstDiscount).toBe(1000);
    expect(nextDiscount).toBe(1000);
    expect(salesTotal([discounted], [returned])).toBe(9000);
    expect(salesProfit([discounted], [], [returned]).profitPiastres).toBe(3000);
    expect(soldItems([discounted], [returned])[0]).toMatchObject({
      qty: 1,
      revenuePiastres: 9000,
    });
  });

  it("distributes indivisible discount piastres predictably across partial returns", () => {
    const discounted = {
      ...receipt("r1", [["a", 3, 1]]),
      discountPiastres: 2,
      totalPiastres: 1,
    };

    expect(discountForReturnedQuantity(discounted, "a", 0, 1)).toBe(1);
    expect(discountForReturnedQuantity(discounted, "a", 1, 1)).toBe(1);
    expect(discountForReturnedQuantity(discounted, "a", 2, 1)).toBe(0);
  });

  it("limits a return to the selected source receipt while accounting for legacy unlinked returns globally", () => {
    const first = receipt("r1", [["a", 3, 100]]);
    const second = receipt("r2", [["a", 2, 100]]);
    const linked = { ...saleReturn("return1", [["a", 1, 100]]), receiptId: first.id };
    const legacy = saleReturn("return2", [["a", 1, 100]]);

    expect(returnableQuantityForReceipt(first.id, "a", [first, second], [linked, legacy])).toBe(2);
    expect(returnableQuantityForReceipt(second.id, "a", [first, second], [linked, legacy])).toBe(2);
    expect(returnableQuantityForReceipt("missing", "a", [first, second], [linked, legacy])).toBe(0);
  });

  it("shows sale invoices and return invoices together in newest-first order", () => {
    const olderSale = receipt("r1", [["a", 1, 100]], "cash", "2026-10-02T12:00:00.000Z");
    const newerSale = receipt("r2", [["a", 2, 100]], "cash", "2026-10-04T12:00:00.000Z");
    const returned = saleReturn("return1", [["a", 1, 100]], "2026-10-05T12:00:00.000Z");

    expect(recentShopInvoices([olderSale, newerSale], [returned])).toMatchObject([
      { kind: "return", id: "return1", totalPiastres: 10_000, pieces: 1 },
      { kind: "sale", id: "r2", totalPiastres: 20_000, pieces: 2 },
      { kind: "sale", id: "r1" },
    ]);
    expect(recentShopInvoices([olderSale, newerSale], [returned], 2)).toHaveLength(2);
  });

  it("filter by payment method", () => {
    expect(receiptsByMethod([r1, r2], "cash")).toHaveLength(1);
    expect(receiptsByMethod([r1, r2], "vodafone")[0]?.id).toBe("r2");
    expect(PAYMENT_LABEL.cash).toBe("نقدًا");
  });

  it("range filter uses real timestamps", () => {
    const inRange = receiptsInRange([r1, r2], new Date("2026-10-01"), new Date("2026-10-03T00:00:00"));
    expect(inRange.map((r) => r.id)).toEqual(["r1"]);
  });

  it("todayRange spans the local calendar day", () => {
    const { start, end } = todayRange(new Date(2026, 9, 30, 15, 30));
    expect(start.getDate()).toBe(30);
    expect(end.getDate()).toBe(31);
    expect(end.getTime() - start.getTime()).toBe(86_400_000);
  });

  it("uses sale-time cost snapshots and estimates legacy receipts from current cost", () => {
    const captured = receipt("r1", [["a", 2, 100]]);
    captured.lines[0]!.costPiastres = 70_00;
    const legacy = receipt("r2", [["a", 1, 100]]);
    const unknown = receipt("r3", [["b", 1, 50]]);

    expect(salesProfit([captured, legacy, unknown], [p("a", 100, "BCa", 60), p("b", 50)])).toEqual({
      profitPiastres: 10_000,
      uncostedLineCount: 1,
      estimatedLegacyLineCount: 1,
    });

  });

  it("subtracts receipt discounts from estimated gross profit", () => {
    const discounted = receipt("r4", [["a", 1, 100]]);
    discounted.discountPiastres = 10_00;
    discounted.totalPiastres -= discounted.discountPiastres;
    expect(salesProfit([discounted], [p("a", 100, "BCa", 60)]).profitPiastres).toBe(30_00);
  });

  it("subtracts the returned margin using the return-time cost snapshot", () => {
    const sold = receipt("r1", [["a", 2, 100]]);
    sold.lines[0]!.costPiastres = 60_00;
    const returned = saleReturn("return1", [["a", 1, 100, 70]]);
    expect(salesProfit([sold], [], [returned]).profitPiastres).toBe(50_00);
  });

  it("excludes a voided legacy return from financial reports", () => {
    const sold = receipt("r1", [["a", 1, 100]]);
    sold.lines[0]!.costPiastres = 60_00;
    const excluded = {
      ...saleReturn("return1", [["a", 1, 100, 60]]),
      voidedAtIso: "2026-11-10T12:00:00.000Z",
      voidReason: "خطأ إدخال",
    };

    expect(returnsTotal([excluded])).toBe(0);
    expect(salesTotal([sold], [excluded])).toBe(10_000);
    expect(salesProfit([sold], [], [excluded]).profitPiastres).toBe(4_000);
    expect(soldItems([sold], [excluded])[0]).toMatchObject({ qty: 1, revenuePiastres: 10_000 });
    expect(recentShopInvoices([sold], [excluded])).toHaveLength(1);
  });
});

describe("supplier purchase payments", () => {
  it("reports amounts paid to suppliers independently from outstanding credit", () => {
    const invoice: SupplierInvoice = {
      id: "supplier-invoice-1",
      number: 1,
      supplierName: "مورد",
      lines: [{
        productId: "product-a",
        name: "منتج",
        barcode: "123",
        qty: 2,
        unitCostPiastres: 10_000,
        lineTotalPiastres: 20_000,
      }],
      totalPiastres: 20_000,
      paidPiastres: 15_000,
      remainingPiastres: 5_000,
      createdAtIso: "2026-10-02T12:00:00.000Z",
    };

    expect(supplierPaymentsTotal([invoice])).toBe(15_000);
    expect(salesTotal([receipt("r1", [["a", 1, 500]])])).toBe(50_000);
  });
});

describe("dailyDrawer — الدرج اليومي", () => {
  const day = new Date(2026, 9, 30, 15, 0, 0);
  const at = (date: Date) => date.toISOString();
  const payment = (id: string, amountPiastres: number, createdAtIso: string): SupplierPayment => ({
    id,
    supplierId: "supplier-1",
    amountPiastres,
    createdAtIso,
  });

  it("starts from cash sales only, subtracts cash returns and today's supplier payments", () => {
    const receipts: Receipt[] = [
      { ...receipt("r1", [["a", 2, 100]], "cash", at(new Date(2026, 9, 30, 10))), totalPiastres: 20_000 },
      { ...receipt("r2", [["a", 1, 50]], "vodafone", at(new Date(2026, 9, 30, 11))), totalPiastres: 5_000 },
      { ...receipt("r3", [["a", 1, 40]], "instapay", at(new Date(2026, 9, 30, 12))), totalPiastres: 4_000 },
    ];
    const returns: SaleReturn[] = [
      { ...saleReturn("ret1", [["a", 1, 20]]), totalPiastres: 2_000, paymentMethod: "cash", createdAtIso: at(new Date(2026, 9, 30, 13)) },
      { ...saleReturn("ret2", [["a", 1, 10]]), totalPiastres: 1_000, paymentMethod: "vodafone", createdAtIso: at(new Date(2026, 9, 30, 13)) },
      { ...saleReturn("ret3", [["a", 1, 5]]), totalPiastres: 500, paymentMethod: "cash", voidedAtIso: at(new Date(2026, 9, 30, 14)), createdAtIso: at(new Date(2026, 9, 30, 13)) },
    ];
    const payments: SupplierPayment[] = [
      payment("p1", 3_000, at(new Date(2026, 9, 30, 14))),
      payment("p0-yesterday", 9_000, at(new Date(2026, 9, 29, 14))),
    ];

    expect(dailyDrawer(receipts, returns, payments, day)).toEqual({
      cashSalesPiastres: 20_000,
      cashReturnsPiastres: 2_000,
      supplierPaymentsPiastres: 3_000,
      drawerPiastres: 15_000,
    });
  });

  it("resets to zero on a new local day", () => {
    const yesterday = new Date(2026, 9, 29, 15, 0, 0);
    const receipts: Receipt[] = [
      { ...receipt("r1", [["a", 1, 100]], "cash", at(yesterday)), totalPiastres: 10_000 },
    ];
    const payments: SupplierPayment[] = [payment("p1", 2_000, at(yesterday))];

    expect(dailyDrawer(receipts, [], payments, day)).toEqual({
      cashSalesPiastres: 0,
      cashReturnsPiastres: 0,
      supplierPaymentsPiastres: 0,
      drawerPiastres: 0,
    });
  });
});

describe("personal expenses and fund support", () => {
  it("subtracts all expenses, adds fund support, and allows negative profit", () => {
    const expenses: ShopExpense[] = [
      { id: "e1", description: "مواصلات", category: "fouad", amountPiastres: 20_000, createdAtIso: "2026-10-02T12:00:00.000Z" },
      { id: "e2", description: "مشتريات", category: "saad", amountPiastres: 30_000, createdAtIso: "2026-10-02T12:00:00.000Z" },
      { id: "e3", description: "كهرباء", category: "shop", amountPiastres: 40_000, createdAtIso: "2026-10-02T12:00:00.000Z" },
    ];
    const contributions: ShopFundContribution[] = [
      { id: "f1", description: "دعم الصندوق", amountPiastres: 10_000, createdAtIso: "2026-10-02T12:00:00.000Z" },
    ];

    expect(shopExpensesTotal(expenses)).toBe(90_000);
    expect(shopExpensesByCategory(expenses)).toEqual({ fouad: 20_000, saad: 30_000, shop: 40_000 });
    expect(fundContributionsTotal(contributions)).toBe(10_000);
    expect(profitAfterExpensesAndFund(50_000, expenses, contributions)).toBe(-30_000);
  });

  it("tracks maintenance support deposits and withdrawals for product purchases", () => {
    const records: ShopFundContribution[] = [
      { id: "f1", description: "دعم الصندوق", amountPiastres: 10_000, createdAtIso: "2026-10-02T12:00:00.000Z" },
      {
        id: "m1",
        description: "دعم الصيانة",
        amountPiastres: 50_000,
        fund: "maintenance",
        direction: "in",
        createdAtIso: "2026-10-02T12:00:00.000Z",
      },
      {
        id: "m2",
        description: "شراء منتجات",
        amountPiastres: 30_000,
        fund: "maintenance",
        direction: "out",
        createdAtIso: "2026-10-03T12:00:00.000Z",
      },
    ];

    expect(fundBalances(records)).toEqual({
      generalInPiastres: 10_000,
      maintenanceInPiastres: 50_000,
      maintenanceOutPiastres: 30_000,
      generalBalancePiastres: 10_000,
      maintenanceBalancePiastres: 20_000,
      totalBalancePiastres: 30_000,
    });
    expect(fundContributionsTotal(records)).toBe(30_000);
    expect(profitAfterExpensesAndFund(50_000, [], records)).toBe(80_000);
  });
});

describe("soldItems aggregation", () => {
  it("aggregates across receipts: qty, revenue, receipts count — sorted by qty", () => {
    const receipts = [
      receipt("r1", [["a", 2, 100], ["b", 5, 20]]),
      receipt("r2", [["a", 3, 100]], "vodafone"),
    ];
    const items = soldItems(receipts);
    expect(items[0]).toMatchObject({ productId: "a", qty: 5, revenuePiastres: 500_00, receiptsCount: 2 });
    expect(items[1]).toMatchObject({ productId: "b", qty: 5, revenuePiastres: 100_00, receiptsCount: 1 });
    expect(items[0]!.revenuePiastres).toBeGreaterThan(items[1]!.revenuePiastres); // tie broken by revenue
  });

  it("empty receipts → no items", () => {
    expect(soldItems([])).toEqual([]);
  });
});

// ---------- cart (POS scan rules) ----------

describe("cart rules", () => {
  it("scan adds qty 1, re-scan increments", () => {
    const prod = p("a", 100, "111");
    let { cart } = addToCart([], prod, 10);
    expect(cart).toHaveLength(1);
    expect(cart[0]!.qty).toBe(1);
    ({ cart } = addToCart(cart, prod, 10));
    expect(cart).toHaveLength(1);
    expect(cart[0]!.qty).toBe(2);
    expect(cartCount(cart)).toBe(2);
  });

  it("scan blocked when stock is exhausted", () => {
    const prod = p("a", 100, "111");
    const res = addToCart([], prod, 0);
    expect(res.error).toBe("out_of_stock");
    expect(res.cart).toHaveLength(0);
  });

  it("cannot scan beyond available stock", () => {
    const prod = p("a", 100, "111");
    let { cart } = addToCart([], prod, 1);
    const second = addToCart(cart, prod, 1);
    expect(second.error).toBe("out_of_stock");
    expect(second.cart[0]!.qty).toBe(1);
  });

  it("setLineQty clamps to stock; qty 0 removes", () => {
    const prod = p("a", 100, "111");
    const { cart } = addToCart([], prod, 3);
    expect(setLineQty(cart, "a", 99, 3)[0]!.qty).toBe(3);
    expect(setLineQty(cart, "a", 0, 3)).toHaveLength(0);
    expect(removeLine(cart, "a")).toHaveLength(0);
  });

  it("cartStockConflict finds the first over-stock line", () => {
    const cart = [
      { productId: "a", barcode: "1", name: "x", pricePiastres: 100, qty: 2 },
      { productId: "b", barcode: "2", name: "y", pricePiastres: 100, qty: 5 },
    ];
    const conflict = cartStockConflict(cart, (id) => (id === "b" ? 4 : 10));
    expect(conflict).toMatchObject({ productId: "b", requested: 5, available: 4 });
    expect(cartStockConflict(cart, () => 10)).toBeNull();
  });
});

// ---------- رأس المال (capital) ----------

const asset = (name: string, priceEgp: number, owner: ShopAsset["owner"] = "fouad"): ShopAsset => ({
  id: `as-${name}`,
  name,
  pricePiastres: priceEgp * 100,
  owner,
  createdAtIso: "2026-10-01T10:00:00.000Z",
});

describe("رأس المال — capital", () => {
  it("stockCostValue uses wholesale cost × on-hand, never sell price", () => {
    const rows = stockTable([p("a", 200, "1", 100), p("b", 500, "2", 300)], [
      move("a", "in", 4),
      move("b", "in", 2),
      move("a", "sale", 1),
    ]);
    // a: (cost 100×3 slated) a sold 1 → 3 × 10,000 = 30,000; b: 2 × 30,000 = 60,000
    expect(stockCostValue(rows)).toBe(90_000);
  });

  it("products without cost count as 0 (old rows)", () => {
    const rows = stockTable([p("a", 200, "1")], [move("a", "in", 5)]); // no costPiastres
    expect(stockCostValue(rows)).toBe(0);
  });

  it("negative? no — clamped to 0", () => {
    const rows = stockTable([p("a", 100, "1", 50)], [move("a", "in", 2), move("a", "sale", 5)]);
    expect(stockCostValue(rows)).toBe(0); // qty clamp ≥ 0
  });

  it("assetsTotal sums equipment prices", () => {
    expect(assetsTotal([asset("ماسح", 1900), asset("طابعة", 2600, "saad")])).toBe(450_000);
    expect(assetsTotal([])).toBe(0);
  });

  it("capitalBreakdown = stockCost + assets with per-product lines", () => {
    const products = [p("a", 200, "1", 100), p("b", 300, "2")];
    const rows = stockTable(products, [move("a", "in", 2)]);
    const breakdown = capitalBreakdown(rows, [asset("ماسح باركود", 1900), asset("طابعة", 500, "saad")]);
    expect(breakdown.stockCost).toBe(20_000); // 2 × 100 ج
    expect(breakdown.assets).toBe(240_000);
    expect(breakdown.fouadAssets).toBe(190_000);
    expect(breakdown.saadAssets).toBe(50_000);
    expect(breakdown.total).toBe(260_000);
    expect(breakdown.lines).toHaveLength(2);
    expect(breakdown.lines[0]).toMatchObject({ productId: "a", qty: 2, costPiastres: 10_000, lineCost: 20_000 });
    // b has no cost → line shows zero and sorts last
    expect(breakdown.lines[1]).toMatchObject({ productId: "b", lineCost: 0 });
  });
});
