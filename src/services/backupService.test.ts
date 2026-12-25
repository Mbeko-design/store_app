import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createBackup, parseBackup, restoreBackup } from "./backupService";
import { db } from "./db";

const emptyData = {
  accounts: [],
  operations: [],
  products: [],
  receipts: [],
  returns: [],
  stockMoves: [],
  shopAssets: [],
  supplierInvoices: [],
  shopExpenses: [],
  fundContributions: [],
  shopCashAccounts: [],
  shopCashMoves: [],
  settings: [],
  profile: [],
};

describe("backup validation", () => {
  it("accepts a supported backup and assigns legacy equipment to Fouad", () => {
    const backup = parseBackup(JSON.stringify({
      format: "basata-tech-backup",
      version: 1,
      createdAtIso: "2026-11-10T00:00:00.000Z",
      data: {
        ...emptyData,
        stockMoves: [{
          id: "move-1",
          productId: "product-1",
          type: "in",
          qty: 3,
          supplierName: "المورد الأول",
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        shopAssets: [{
          id: "asset-1",
          name: "طابعة",
          pricePiastres: 50000,
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        supplierInvoices: [{
          id: "supplier-invoice-1",
          number: 1,
          supplierName: "المورد الأول",
          lines: [{
            productId: "product-1",
            name: "منتج",
            barcode: "123",
            qty: 2,
            unitCostPiastres: 10000,
            lineTotalPiastres: 20000,
          }],
          totalPiastres: 20000,
          paidPiastres: 15000,
          remainingPiastres: 5000,
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        shopExpenses: [{
          id: "expense-1",
          description: "مواصلات",
          category: "fouad",
          amountPiastres: 3000,
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        fundContributions: [{
          id: "fund-1",
          description: "دعم الصندوق",
          amountPiastres: 5000,
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        settings: [{ key: "supplierInvoiceSeq", value: "1" }],
      },
    }));

    expect(backup.data.shopAssets[0]?.owner).toBe("fouad");
    expect(backup.data.stockMoves[0]?.supplierName).toBe("المورد الأول");
    expect(backup.data.supplierInvoices[0]).toMatchObject({
      supplierName: "المورد الأول",
      paidPiastres: 15000,
      remainingPiastres: 5000,
    });
    expect(backup.data.shopExpenses[0]?.category).toBe("fouad");
    expect(backup.data.fundContributions[0]?.amountPiastres).toBe(5000);
    expect(backup.data.settings[0]?.key).toBe("supplierInvoiceSeq");
  });

  it("backs up and restores supplier invoices with paid and due amounts", async () => {
    const invoice = {
      id: "supplier-invoice-roundtrip",
      number: 1,
      supplierName: "المورد",
      lines: [{
        productId: "product-1",
        name: "منتج",
        barcode: "123",
        qty: 2,
        unitCostPiastres: 10000,
        lineTotalPiastres: 20000,
      }],
      totalPiastres: 20000,
      paidPiastres: 12000,
      remainingPiastres: 8000,
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    await db.supplierInvoices.put(invoice);
    const expense = {
      id: "shop-expense-roundtrip",
      description: "مواصلات",
      category: "fouad" as const,
      amountPiastres: 3000,
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    const contribution = {
      id: "fund-contribution-roundtrip",
      description: "دعم الصندوق",
      amountPiastres: 5000,
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    await db.shopExpenses.put(expense);
    await db.fundContributions.put(contribution);

    const backup = await createBackup();
    expect(backup.data.supplierInvoices).toEqual([invoice]);
    expect(backup.data.shopExpenses).toEqual([expense]);
    expect(backup.data.fundContributions).toEqual([contribution]);
    await db.supplierInvoices.clear();
    await db.shopExpenses.clear();
    await db.fundContributions.clear();
    await restoreBackup(backup);

    // Legacy invoices without supplierId are linked to a backfilled supplier and payment.
    const restoredInvoices = await db.supplierInvoices.toArray();
    expect(restoredInvoices).toEqual([
      expect.objectContaining({ ...invoice, supplierId: expect.any(String) }),
    ]);
    const suppliers = await db.suppliers.toArray();
    expect(suppliers).toEqual([
      expect.objectContaining({ name: "المورد", createdAtIso: invoice.createdAtIso }),
    ]);
    expect(restoredInvoices[0]?.supplierId).toBe(suppliers[0]?.id);
    await expect(db.supplierPayments.toArray()).resolves.toEqual([
      expect.objectContaining({
        supplierId: suppliers[0]?.id,
        invoiceId: invoice.id,
        amountPiastres: 12000,
      }),
    ]);
    await expect(db.shopExpenses.toArray()).resolves.toEqual([expense]);
    await expect(db.fundContributions.toArray()).resolves.toEqual([contribution]);
  });

  it("backs up and restores maintenance fund movements", async () => {
    const records = [
      {
        id: "maintenance-in",
        description: "دعم الصيانة للصندوق",
        amountPiastres: 9000,
        fund: "maintenance" as const,
        direction: "in" as const,
        createdAtIso: "2026-11-10T00:00:00.000Z",
      },
      {
        id: "maintenance-out",
        description: "شراء منتجات",
        amountPiastres: 4000,
        fund: "maintenance" as const,
        direction: "out" as const,
        note: "بضاعة جديدة",
        createdAtIso: "2026-11-11T00:00:00.000Z",
      },
    ];
    await db.fundContributions.bulkPut(records);

    const backup = await createBackup();
    expect(backup.data.fundContributions).toEqual(expect.arrayContaining(records));
    const parsed = parseBackup(JSON.stringify(backup));

    await db.fundContributions.clear();
    await restoreBackup(parsed);

    await expect(db.fundContributions.toArray()).resolves.toEqual(
      expect.arrayContaining(records),
    );
  });

  it("backs up and restores suppliers and supplier payments", async () => {
    const supplier = {
      id: "supplier-roundtrip",
      name: "مورد الأجهزة",
      phone: "01012345678",
      note: "مورد أساسي",
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    const payment = {
      id: "supplier-payment-roundtrip",
      supplierId: supplier.id,
      invoiceId: "supplier-invoice-roundtrip",
      amountPiastres: 4000,
      note: "دفعة مؤجلة",
      createdAtIso: "2026-11-12T00:00:00.000Z",
    };
    await db.suppliers.put(supplier);
    await db.supplierPayments.put(payment);

    const backup = await createBackup();
    expect(backup.data.suppliers).toEqual(expect.arrayContaining([supplier]));
    expect(backup.data.supplierPayments).toEqual(expect.arrayContaining([payment]));

    await db.suppliers.clear();
    await db.supplierPayments.clear();
    await restoreBackup(backup);

    await expect(db.suppliers.get(supplier.id)).resolves.toEqual(supplier);
    await expect(db.supplierPayments.get(payment.id)).resolves.toEqual(payment);
  });

  it("backs up and restores supplier returns and credit invoices", async () => {
    const invoice = {
      id: "supplier-invoice-returned",
      number: 2,
      supplierId: "supplier-roundtrip",
      supplierName: "مورد الأجهزة",
      lines: [{
        productId: "product-1",
        name: "منتج",
        barcode: "123",
        qty: 2,
        unitCostPiastres: 10000,
        lineTotalPiastres: 20000,
      }],
      totalPiastres: 20000,
      returnedPiastres: 12000,
      paidPiastres: 10000,
      remainingPiastres: -2000,
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    const returnRecord = {
      id: "supplier-return-roundtrip",
      number: 1,
      invoiceId: invoice.id,
      supplierId: "supplier-roundtrip",
      supplierName: "مورد الأجهزة",
      lines: [{
        productId: "product-1",
        name: "منتج",
        barcode: "123",
        qty: 1,
        unitCostPiastres: 12000,
        lineTotalPiastres: 12000,
      }],
      totalPiastres: 12000,
      note: "مرتجع",
      createdAtIso: "2026-11-13T00:00:00.000Z",
    };
    const supplier = {
      id: "supplier-roundtrip",
      name: "مورد الأجهزة",
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    await db.suppliers.put(supplier);
    await db.supplierInvoices.put(invoice);
    await db.supplierReturns.put(returnRecord);

    const backup = await createBackup();
    expect(backup.data.supplierInvoices).toEqual(expect.arrayContaining([invoice]));
    expect(backup.data.supplierReturns).toEqual(expect.arrayContaining([returnRecord]));
    const parsed = parseBackup(JSON.stringify(backup));

    await db.supplierInvoices.clear();
    await db.supplierReturns.clear();
    await restoreBackup(parsed);

    await expect(db.supplierInvoices.get(invoice.id)).resolves.toEqual(invoice);
    await expect(db.supplierReturns.get(returnRecord.id)).resolves.toEqual(returnRecord);
  });

  it("backs up and restores coupon batches and accepts older backups without them", async () => {
    const coupons = [
      {
        id: "coupon-available",
        batchId: "batch-1",
        code: "CPN-AAAAAAAAAAAAAAAA",
        store: "alban_sharaf" as const,
        status: "available" as const,
        discountType: "fixed" as const,
        discountPiastres: 2500,
        createdAtIso: "2026-11-10T00:00:00.000Z",
      },
      {
        id: "coupon-redeemed",
        batchId: "batch-1",
        code: "CPN-BBBBBBBBBBBBBBBB",
        store: "mr_giny" as const,
        status: "redeemed" as const,
        discountType: "percent" as const,
        discountPercent: 10,
        createdAtIso: "2026-11-10T00:00:00.000Z",
        redeemedAtIso: "2026-11-11T00:00:00.000Z",
        redeemedReceiptId: "receipt-1",
      },
    ];
    await db.discountCoupons.bulkPut(coupons);

    const backup = await createBackup();
    expect(backup.data.discountCoupons).toEqual(coupons);
    const parsed = parseBackup(JSON.stringify(backup));
    await db.discountCoupons.clear();
    await restoreBackup(parsed);
    await expect(db.discountCoupons.toArray()).resolves.toEqual(coupons);

    const olderBackup = parseBackup(JSON.stringify({
      format: "basata-tech-backup",
      version: 1,
      createdAtIso: "2026-11-10T00:00:00.000Z",
      data: emptyData,
    }));
    expect(olderBackup.data.discountCoupons).toEqual([]);
  });

  it("accepts return records and defaults returns in an older backup to an empty list", () => {
    const legacy = { ...emptyData };
    delete (legacy as Partial<typeof emptyData>).returns;
    delete (legacy as Partial<typeof emptyData>).supplierInvoices;
    delete (legacy as Partial<typeof emptyData>).shopExpenses;
    delete (legacy as Partial<typeof emptyData>).fundContributions;
    const olderBackup = parseBackup(JSON.stringify({
      format: "basata-tech-backup",
      version: 1,
      createdAtIso: "2026-11-10T00:00:00.000Z",
      data: legacy,
    }));
    expect(olderBackup.data.returns).toEqual([]);
    expect(olderBackup.data.supplierInvoices).toEqual([]);
    expect(olderBackup.data.shopExpenses).toEqual([]);
    expect(olderBackup.data.fundContributions).toEqual([]);

    const backup = parseBackup(JSON.stringify({
      format: "basata-tech-backup",
      version: 1,
      createdAtIso: "2026-11-10T00:00:00.000Z",
      data: {
        ...emptyData,
        receipts: [{
          id: "receipt-1",
          number: 1,
          lines: [],
          totalPiastres: 0,
          paymentMethod: "cash",
          note: "ملاحظة البيع",
          updatedAtIso: "2026-11-11T00:00:00.000Z",
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        returns: [{
          id: "return-1",
          number: 1,
          receiptId: "receipt-1",
          lines: [{
            productId: "product-1",
            barcode: "123",
            name: "منتج",
            pricePiastres: 2500,
            costPiastres: 1500,
            qty: 1,
            discountPiastres: 100,
          }],
          totalPiastres: 2400,
          paymentMethod: "cash",
          note: "ملاحظة المرتجع",
          voidedAtIso: "2026-11-11T00:00:00.000Z",
          voidReason: "خطأ/تكرار إدخال",
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        stockMoves: [{
          id: "move-return",
          productId: "product-1",
          type: "return",
          qty: 1,
          refReceiptId: "receipt-1",
          refReturnId: "return-1",
          createdAtIso: "2026-11-10T00:00:00.000Z",
        }],
        settings: [{ key: "returnSeq", value: "1" }],
      },
    }));
    expect(backup.data.receipts[0]).toMatchObject({
      note: "ملاحظة البيع",
      updatedAtIso: "2026-11-11T00:00:00.000Z",
    });
    expect(backup.data.returns[0]).toMatchObject({
      totalPiastres: 2400,
      lines: [{ discountPiastres: 100 }],
    });
    expect(backup.data.returns[0]).toMatchObject({ receiptId: "receipt-1", note: "ملاحظة المرتجع" });
    expect(backup.data.returns[0]).toMatchObject({
      voidedAtIso: "2026-11-11T00:00:00.000Z",
      voidReason: "خطأ/تكرار إدخال",
    });
    expect(backup.data.stockMoves[0]?.refReceiptId).toBe("receipt-1");
    expect(backup.data.stockMoves[0]?.refReturnId).toBe("return-1");
    expect(backup.data.settings[0]?.key).toBe("returnSeq");
  });

  it("rejects unsupported versions and malformed rows", () => {
    expect(() => parseBackup(JSON.stringify({
      format: "basata-tech-backup",
      version: 99,
      createdAtIso: "2026-11-10T00:00:00.000Z",
      data: emptyData,
    }))).toThrow("unsupported_backup");

    expect(() => parseBackup(JSON.stringify({
      format: "basata-tech-backup",
      version: 1,
      createdAtIso: "2026-11-10T00:00:00.000Z",
      data: { ...emptyData, products: [{ id: "broken" }] },
    }))).toThrow("invalid_backup_data");
  });

  it("backs up and restores shop cash accounts, transfers, and InstaPay receipts", async () => {
    const account = {
      id: "shop-cash-account-backup",
      name: "رقم سعد",
      provider: "instapay" as const,
      phone: "01012345678",
      openingBalancePiastres: 20_000,
      createdAtIso: "2026-11-10T00:00:00.000Z",
    };
    const transfer = {
      id: "shop-cash-move-backup",
      kind: "withdraw" as const,
      cashDeltaPiastres: -5_000,
      accountId: account.id,
      accountDeltaPiastres: 5_200,
      customerLast4: "1234",
      createdAtIso: "2026-11-11T00:00:00.000Z",
    };
    const receipt = {
      id: "instapay-receipt-backup",
      number: 1,
      lines: [],
      totalPiastres: 3_000,
      paymentMethod: "instapay" as const,
      cashAccountId: account.id,
      createdAtIso: "2026-11-12T00:00:00.000Z",
    };

    await Promise.all([
      db.shopCashAccounts.clear(),
      db.shopCashMoves.clear(),
      db.receipts.clear(),
      db.settings.clear(),
    ]);
    await db.shopCashAccounts.put(account);
    await db.shopCashMoves.put(transfer);
    await db.receipts.put(receipt);
    await db.settings.bulkPut([
      { key: "shopCashOpening", value: "10000" },
      { key: "shopCashOpeningDate", value: "2026-11-12" },
      { key: "shopCashStartedAt", value: "2026-11-12T00:00:00.000Z" },
    ]);

    const backup = parseBackup(JSON.stringify(await createBackup()));
    expect(backup.data.shopCashAccounts).toEqual([account]);
    expect(backup.data.shopCashMoves).toEqual([transfer]);
    expect(backup.data.receipts).toEqual([receipt]);

    await Promise.all([
      db.shopCashAccounts.clear(),
      db.shopCashMoves.clear(),
      db.receipts.clear(),
      db.settings.clear(),
    ]);
    await restoreBackup(backup);
    await expect(db.shopCashAccounts.toArray()).resolves.toEqual([account]);
    await expect(db.shopCashMoves.toArray()).resolves.toEqual([transfer]);
    await expect(db.receipts.toArray()).resolves.toEqual([receipt]);
    await expect(db.settings.toArray()).resolves.toEqual(expect.arrayContaining([
      { key: "shopCashOpening", value: "10000" },
      { key: "shopCashOpeningDate", value: "2026-11-12" },
    ]));
  });

  it("backs up and restores standalone drawer movements", async () => {
    const moves = [
      {
        id: "drawer-in",
        direction: "in" as const,
        amountPiastres: 12_000,
        note: "إيداع في الدرج",
        createdAtIso: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "drawer-out",
        direction: "out" as const,
        amountPiastres: 4_500,
        createdAtIso: "2026-12-02T00:00:00.000Z",
      },
    ];
    await db.shopDrawerMoves.clear();
    await db.shopDrawerMoves.bulkPut(moves);

    const backup = parseBackup(JSON.stringify(await createBackup()));
    expect(backup.data.shopDrawerMoves).toEqual(moves);

    await db.shopDrawerMoves.clear();
    await restoreBackup(backup);
    await expect(db.shopDrawerMoves.toArray()).resolves.toEqual(moves);
  });
});
