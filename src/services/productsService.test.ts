import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { createProduct, updateProduct } from "./productsService";

beforeEach(async () => {
  await Promise.all([
    db.products.clear(),
    db.stockMoves.clear(),
    db.suppliers.clear(),
  ]);
});

describe("productsService supplier + cost validation", () => {
  it("creates a product without a supplier", async () => {
    const product = await createProduct({
      barcode: "P-1",
      name: "شاحن",
      pricePiastres: 10_000,
      costPiastres: 6_000,
      initialQty: 0,
    });
    expect(product.supplierId).toBeUndefined();
    await expect(db.suppliers.count()).resolves.toBe(0);
  });

  it("links a product to an existing supplier", async () => {
    await db.suppliers.put({
      id: "supplier-1",
      name: "مورد الشواحن",
      createdAtIso: "2026-11-10T00:00:00.000Z",
    });
    const product = await createProduct({
      barcode: "P-2",
      name: "شاحن",
      pricePiastres: 10_000,
      costPiastres: 6_000,
      initialQty: 2,
      supplierId: "supplier-1",
    });
    expect(product.supplierId).toBe("supplier-1");
    await expect(db.stockMoves.toArray()).resolves.toMatchObject([
      { productId: product.id, supplierName: "مورد الشواحن", qty: 2 },
    ]);
  });

  it("auto-creates a supplier from supplierName and reuses it for the same name", async () => {
    const first = await createProduct({
      barcode: "P-3",
      name: "منتج أول",
      pricePiastres: 10_000,
      costPiastres: 6_000,
      initialQty: 0,
      supplierName: " مورد جديد ",
    });
    const second = await createProduct({
      barcode: "P-4",
      name: "منتج ثان",
      pricePiastres: 10_000,
      costPiastres: 6_000,
      initialQty: 0,
      supplierName: "مورد جديد",
    });
    const suppliers = await db.suppliers.toArray();
    expect(suppliers).toHaveLength(1);
    expect(suppliers[0]?.name).toBe("مورد جديد");
    expect(first.supplierId).toBe(suppliers[0]?.id);
    expect(second.supplierId).toBe(suppliers[0]?.id);
  });

  it("rejects wholesale cost above sell price when creating", async () => {
    await expect(createProduct({
      barcode: "P-5",
      name: "شاحن",
      pricePiastres: 5_000,
      costPiastres: 5_001,
      initialQty: 0,
    })).rejects.toThrow("cost_exceeds_price");
    await expect(db.products.count()).resolves.toBe(0);
  });

  it("updates supplier, allows clearing it, and rejects invalid supplier/cost", async () => {
    await db.suppliers.put({
      id: "supplier-1",
      name: "مورد الشواحن",
      createdAtIso: "2026-11-10T00:00:00.000Z",
    });
    const product = await createProduct({
      barcode: "P-6",
      name: "شاحن",
      pricePiastres: 10_000,
      costPiastres: 6_000,
      initialQty: 0,
    });

    await expect(updateProduct(product.id, { supplierId: "supplier-1" })).resolves.toMatchObject({
      supplierId: "supplier-1",
    });
    const cleared = await updateProduct(product.id, { supplierId: null });
    expect(cleared.supplierId).toBeUndefined();
    expect("supplierId" in cleared).toBe(false);
    await expect(updateProduct(product.id, { supplierId: "missing" })).rejects.toThrow("supplier_not_found");
    await expect(updateProduct(product.id, { costPiastres: 10_001 })).rejects.toThrow("cost_exceeds_price");
    await expect(updateProduct(product.id, { pricePiastres: 5_000 })).rejects.toThrow("cost_exceeds_price");
  });
});
