import { useMemo, useState } from "react";
import { Button } from "../components/Button";
import { BarcodeLabelDialog } from "../components/BarcodeLabelDialog";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icon";
import { ProductFormDialog } from "../components/ProductFormDialog";
import { StockBadge } from "../components/ShopBadges";
import { SkeletonList, LoadingBlock } from "../components/Skeleton";
import { StockDialog } from "../components/StockDialog";
import { useToast } from "../components/Toast";
import { useLoading } from "../hooks/useData";
import { useArchivedProducts, useShopView } from "../hooks/useShop";
import type { Product } from "../shop/types";
import { formatEgp } from "../utils/format";
import { archiveProduct, restoreProduct } from "../services/productsService";

/** المنتجات — catalog list, search, register (scan) / edit, stock shortcuts. */
export function ProductsPage() {
  const view = useShopView();
  const archivedProducts = useArchivedProducts();
  const loading = useLoading(view);
  const toast = useToast();

  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | undefined>(undefined);
  const [presetBarcode, setPresetBarcode] = useState("");
  const [stockTarget, setStockTarget] = useState<{ product: Product; mode: "in" | "count" } | undefined>();
  const [labelTarget, setLabelTarget] = useState<{ product: Product; stock: number } | undefined>();
  const [archiving, setArchiving] = useState<Product | undefined>();
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [restoringId, setRestoringId] = useState<string | undefined>();

  const rows = useMemo(() => {
    if (!view) return [];
    const q = query.trim().toLowerCase();
    if (!q) return view.rows;
    return view.rows.filter(
      (r) => r.product.name.toLowerCase().includes(q) || r.product.barcode.toLowerCase().includes(q),
    );
  }, [view, query]);

  const supplierNameById = useMemo(
    () => new Map((view?.suppliers ?? []).map((supplier) => [supplier.id, supplier.name])),
    [view],
  );

  const openCreate = () => {
    setEditing(undefined);
    setPresetBarcode("");
    setFormOpen(true);
  };

  const confirmArchive = async () => {
    if (!archiving) return;
    setArchiveBusy(true);
    try {
      await archiveProduct(archiving.id);
      toast.success("تم إخفاء المنتج مع الاحتفاظ بسجله");
      setArchiving(undefined);
    } catch {
      toast.error("تعذر أرشفة المنتج");
    } finally {
      setArchiveBusy(false);
    }
  };

  const restore = async (product: Product) => {
    setRestoringId(product.id);
    try {
      await restoreProduct(product.id);
      toast.success("تم إرجاع المنتج للمخزون");
    } catch {
      toast.error("تعذر إرجاع المنتج");
    } finally {
      setRestoringId(undefined);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <LoadingBlock label="جارٍ تحميل المنتجات…" />
        <SkeletonList rows={6} />
      </div>
    );
  }
  if (!view) return null;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Icon name="filter" size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            id="prod-search"
            type="search"
            value={query}
            placeholder="ابحث بالاسم أو الباركود…"
            onChange={(e) => setQuery(e.target.value)}
            className="h-11 w-full rounded-md border border-line bg-card ps-9 pe-3 text-base"
          />
        </div>
        <Button type="button" variant="primary" onClick={openCreate}>
          <Icon name="plus" size={16} />
          تسجيل منتج جديد
        </Button>
      </div>

      {view.rows.length === 0 ? (
        <EmptyState
          icon="box"
          title="لا توجد منتجات بعد"
          description="سجّل أول منتج: امسح الباركود ثم أدخل الاسم والسعر."
          action={
            <Button type="button" variant="primary" onClick={openCreate}>
              <Icon name="plus" size={16} />
              تسجيل منتج جديد
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        <EmptyState icon="filter" title="لا نتائج للبحث" description={`لا يوجد منتج يطابق «${query}».`} />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="قائمة المنتجات">
          {rows.map(({ product, stock, status }) => (
            <li key={product.id} className="flex flex-col rounded-lg border border-line bg-card p-4 shadow-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate font-extrabold">{product.name}</h3>
                  <p dir="ltr" className="mt-1 text-start font-mono text-xs text-ink-3">
                    {product.barcode}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-ink-3">
                    {product.supplierId && supplierNameById.get(product.supplierId)
                      ? `المورد: ${supplierNameById.get(product.supplierId)}`
                      : "بدون مورد"}
                  </p>
                </div>
                <StockBadge status={status} />
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-md bg-page p-2.5">
                  <dt className="text-xs text-ink-3">سعر البيع</dt>
                  <dd className="bidi font-extrabold text-ink">{formatEgp(product.pricePiastres)}</dd>
                </div>
                <div className="rounded-md bg-page p-2.5">
                  <dt className="text-xs text-ink-3">المتوفر</dt>
                  <dd className="bidi font-extrabold text-ink">{stock} قطعة</dd>
                </div>
              </dl>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="quiet"
                  className="h-9 flex-1 px-2"
                  onClick={() => setStockTarget({ product, mode: "in" })}
                >
                  <Icon name="plus" size={14} />
                  إدخال مخزون
                </Button>
                <Button
                  type="button"
                  variant="quiet"
                  className="h-9 flex-1 px-2"
                  onClick={() => setStockTarget({ product, mode: "count" })}
                >
                  <Icon name="list" size={14} />
                  جرد
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-9 px-2"
                  aria-label={`تعديل ${product.name}`}
                  onClick={() => {
                    setEditing(product);
                    setPresetBarcode("");
                    setFormOpen(true);
                  }}
                >
                  <Icon name="edit" size={14} />
                  تعديل
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-9 px-2"
                  onClick={() => setLabelTarget({ product, stock })}
                >
                  <Icon name="barcode" size={14} />
                  طباعة ملصقات
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  className="h-9 px-2"
                  aria-label={`أرشفة ${product.name}`}
                  onClick={() => setArchiving(product)}
                >
                  <Icon name="archive" size={14} />
                  إخفاء
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {archivedProducts && archivedProducts.length > 0 && (
        <section aria-labelledby="archived-products-heading" className="space-y-3">
          <h2 id="archived-products-heading" className="text-lg font-extrabold">
            المنتجات المؤرشفة <span className="text-sm font-bold text-ink-3">({archivedProducts.length})</span>
          </h2>
          <p className="text-sm text-ink-2">الفواتير وحركات المخزون محفوظة. أعد المنتج إلى القائمة لتتمكن من بيعه مجددًا.</p>
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {archivedProducts.map((product) => (
              <li key={product.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-40 flex-1">
                  <p className="font-bold">{product.name}</p>
                  <p dir="ltr" className="mt-0.5 text-start font-mono text-xs text-ink-3">{product.barcode}</p>
                </div>
                <span className="rounded-full bg-page px-3 py-1 text-xs font-bold text-ink-3">مؤرشف</span>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-9"
                  loading={restoringId === product.id}
                  disabled={Boolean(restoringId)}
                  onClick={() => restore(product)}
                >
                  <Icon name="restore" size={14} />
                  إرجاع للمخزون
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ProductFormDialog
        open={formOpen}
        product={editing}
        barcodePreset={presetBarcode}
        onClose={() => setFormOpen(false)}
        onStockInShortcut={(existing) => {
          setFormOpen(false);
          setStockTarget({ product: existing, mode: "in" });
        }}
      />
      <StockDialog
        open={Boolean(stockTarget)}
        mode={stockTarget?.mode ?? "in"}
        product={stockTarget?.product}
        stock={view.rows.find((r) => r.product.id === stockTarget?.product.id)?.stock ?? 0}
        onClose={() => setStockTarget(undefined)}
      />
      <BarcodeLabelDialog
        product={labelTarget?.product}
        stock={labelTarget?.stock ?? 0}
        onClose={() => setLabelTarget(undefined)}
      />
      <ConfirmDialog
        open={Boolean(archiving)}
        danger
        title="إخفاء المنتج من القائمة؟"
        message={
          archiving
            ? `سيختفي «${archiving.name}» من المنتجات والمخزون ولن يقبل بالبيع. الفواتير وحركات المخزون محفوظة، ويمكن إرجاعه من المنتجات المؤرشفة.`
            : ""
        }
        confirmLabel="إخفاء المنتج"
        loading={archiveBusy}
        onConfirm={confirmArchive}
        onClose={() => setArchiving(undefined)}
      />
    </div>
  );
}
