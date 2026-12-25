import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Button, buttonCls } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icon";
import { LoadingBlock, SkeletonList } from "../components/Skeleton";
import { SummaryCard } from "../components/SummaryCard";
import { SupplierFormDialog } from "../components/SupplierFormDialog";
import { useLoading } from "../hooks/useData";
import { useShopView } from "../hooks/useShop";
import { supplierGroupStats, UNASSIGNED_SUPPLIER_KEY } from "../shop";
import type { Supplier } from "../shop/types";
import { formatEgp } from "../utils/format";

/** الموردون — supplier directory grouped with their products and deferred payables. */
export function SuppliersPage() {
  const view = useShopView();
  const loading = useLoading(view);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | undefined>(undefined);

  const groups = useMemo(
    () => (view ? supplierGroupStats(view.rows, view.suppliers, view.supplierInvoices) : []),
    [view],
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <LoadingBlock label="جارٍ تحميل الموردين…" />
        <SkeletonList rows={5} />
      </div>
    );
  }
  if (!view) return null;

  const supplierGroups = groups.filter((group) => group.supplier);
  const unassignedGroup = groups.find((group) => group.key === UNASSIGNED_SUPPLIER_KEY);
  const totalOutstanding = supplierGroups.reduce((sum, group) => sum + group.outstandingPiastres, 0);
  const linkedProducts = supplierGroups.reduce((sum, group) => sum + group.productCount, 0);

  const openCreate = () => {
    setEditing(undefined);
    setFormOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold">الموردون</h2>
          <p className="mt-1 text-sm text-ink-3">
            كل مورد له صفحته الخاصة بمنتجاته وفواتيره والمبالغ المؤجلة المستحقة له.
          </p>
        </div>
        <Button type="button" variant="primary" className="h-10" onClick={openCreate}>
          <Icon name="plus" size={16} />
          إضافة مورد
        </Button>
      </div>

      <section aria-label="إجماليات الموردين" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="عدد الموردين" amount={`${supplierGroups.length}`} tone="brand" icon="user" />
        <SummaryCard
          label="منتجات مرتبطة بموردين"
          amount={`${linkedProducts}`}
          tone="cash"
          icon="box"
          sub={`من إجمالي ${view.rows.length} منتج نشط`}
        />
        <SummaryCard
          label="إجمالي المستحق للموردين"
          amount={formatEgp(totalOutstanding)}
          tone={totalOutstanding > 0 ? "neg" : "pos"}
          icon="wallet"
          sub="المتبقي من الفواتير الآجلة"
        />
        <SummaryCard
          label="منتجات بدون مورد"
          amount={`${unassignedGroup?.productCount ?? 0}`}
          tone="brand"
          icon="box"
          sub={unassignedGroup ? `${unassignedGroup.pieces} قطعة` : "لا توجد منتجات بدون مورد"}
        />
      </section>

      <section aria-labelledby="suppliers-list-heading" className="space-y-3">
        <h2 id="suppliers-list-heading" className="text-lg font-extrabold">
          قائمة الموردين <span className="text-sm font-bold text-ink-3">({supplierGroups.length})</span>
        </h2>
        {supplierGroups.length === 0 ? (
          <EmptyState
            icon="user"
            title="لا يوجد موردون بعد"
            description="أضف موردًا لتجميع منتجاته في صفحة مستقلة وتسجيل الفواتير والمبالغ المؤجلة له."
            action={
              <Button type="button" variant="primary" onClick={openCreate}>
                <Icon name="plus" size={16} />
                إضافة مورد
              </Button>
            }
          />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="قائمة الموردين">
            {supplierGroups.map((group) => {
              const supplier = group.supplier!;
              return (
                <li key={group.key} className="flex flex-col rounded-lg border border-line bg-card p-4 shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-extrabold">{supplier.name}</h3>
                      {supplier.phone && (
                        <p dir="ltr" className="mt-0.5 text-start text-xs font-semibold text-ink-3">
                          {supplier.phone}
                        </p>
                      )}
                      {supplier.note && <p className="mt-1 line-clamp-2 text-xs text-ink-3">{supplier.note}</p>}
                    </div>
                    <Button
                      type="button"
                      variant="quiet"
                      className="h-8 px-2"
                      aria-label={`تعديل بيانات المورد ${supplier.name}`}
                      onClick={() => {
                        setEditing(supplier);
                        setFormOpen(true);
                      }}
                    >
                      <Icon name="edit" size={15} />
                    </Button>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div className="rounded-md bg-page p-2.5">
                      <dt className="text-xs text-ink-3">المنتجات</dt>
                      <dd className="bidi font-extrabold text-ink">{group.productCount} منتج</dd>
                    </div>
                    <div className="rounded-md bg-page p-2.5">
                      <dt className="text-xs text-ink-3">القطع</dt>
                      <dd className="bidi font-extrabold text-ink">{group.pieces} قطعة</dd>
                    </div>
                    <div className="rounded-md bg-page p-2.5">
                      <dt className="text-xs text-ink-3">المستحق للمورد</dt>
                      <dd className={`bidi font-extrabold ${group.outstandingPiastres > 0 ? "text-neg" : "text-pos"}`}>
                        {formatEgp(group.outstandingPiastres)}
                      </dd>
                    </div>
                    <div className="rounded-md bg-page p-2.5">
                      <dt className="text-xs text-ink-3">تكلفة المخزون</dt>
                      <dd className="bidi font-extrabold text-ink">{formatEgp(group.stockCostPiastres)}</dd>
                    </div>
                  </dl>

                  <Link
                    to={`/shop/suppliers/${supplier.id}`}
                    className={buttonCls("secondary", "mt-3 h-10 w-full")}
                  >
                    فتح صفحة المورد
                    <Icon name="chevronLeft" size={16} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="unassigned-products-heading" className="space-y-3">
        <h2 id="unassigned-products-heading" className="text-lg font-extrabold">منتجات بدون مورد</h2>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-card p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-brand/8 text-brand">
              <Icon name="box" size={16} />
            </span>
            <div className="min-w-0">
              <p className="font-bold">
                {unassignedGroup ? `${unassignedGroup.productCount} منتج · ${unassignedGroup.pieces} قطعة` : "لا توجد منتجات بدون مورد"}
              </p>
              <p className="text-xs text-ink-3">
                {unassignedGroup
                  ? `قيمة المخزون بسعر البيع ${formatEgp(unassignedGroup.stockValuePiastres)} — يمكن إسنادها لمورد من صفحة تعديل المنتج.`
                  : "كل المنتجات النشطة مرتبطة بموردين."}
              </p>
            </div>
          </div>
          <Link to={`/shop/suppliers/${UNASSIGNED_SUPPLIER_KEY}`} className={buttonCls("secondary", "h-10")}>
            عرض المنتجات
            <Icon name="chevronLeft" size={16} />
          </Link>
        </div>
      </section>

      <SupplierFormDialog
        open={formOpen}
        supplier={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(undefined);
        }}
      />
    </div>
  );
}
