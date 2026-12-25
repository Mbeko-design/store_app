import { useState } from "react";
import { Link, useParams } from "react-router";
import { Button, buttonCls } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icon";
import { LoadingBlock, SkeletonList } from "../components/Skeleton";
import { StockBadge } from "../components/ShopBadges";
import { StockDialog } from "../components/StockDialog";
import { SummaryCard } from "../components/SummaryCard";
import { ProductFormDialog } from "../components/ProductFormDialog";
import { SupplierFormDialog } from "../components/SupplierFormDialog";
import { SupplierInvoiceDialog } from "../components/SupplierInvoiceDialog";
import { SupplierPaymentDialog } from "../components/SupplierPaymentDialog";
import { SupplierReturnDialog } from "../components/SupplierReturnDialog";
import { useLoading } from "../hooks/useData";
import { useShopView } from "../hooks/useShop";
import {
  invoicesForSupplier,
  paymentsForSupplier,
  supplierOutstanding,
  supplierPaymentsTotal,
  supplierReturnableLines,
  UNASSIGNED_SUPPLIER_KEY,
} from "../shop";
import type { Product, SupplierInvoice } from "../shop/types";
import { formatDate, formatDateTime, formatEgp } from "../utils/format";

/** صفحة المورد — منتجاته، إضافة منتجات، الفواتير الآجلة وتسجيل السداد. */
export function SupplierDetailsPage() {
  const { id } = useParams();
  const view = useShopView();
  const loading = useLoading(view);

  const [productFormOpen, setProductFormOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [editSupplierOpen, setEditSupplierOpen] = useState(false);
  const [paymentInvoice, setPaymentInvoice] = useState<SupplierInvoice | undefined>();
  const [returnInvoice, setReturnInvoice] = useState<SupplierInvoice | undefined>();
  const [stockTarget, setStockTarget] = useState<{ product: Product; mode: "in" | "count" } | undefined>();

  if (loading) {
    return (
      <div className="space-y-4">
        <LoadingBlock label="جارٍ تحميل بيانات المورد…" />
        <SkeletonList rows={6} />
      </div>
    );
  }
  if (!view) return null;

  const isUnassigned = id === UNASSIGNED_SUPPLIER_KEY;
  const supplier = !isUnassigned ? view.suppliers.find((item) => item.id === id) : undefined;
  if (!id || (!isUnassigned && !supplier)) {
    return (
      <EmptyState
        icon="user"
        title="المورد غير موجود"
        description="ربما تم تغيير البيانات أو الرابط غير صحيح."
        action={
          <Link to="/shop/suppliers" className={buttonCls("primary")}>
            <Icon name="chevronRight" size={16} />
            الرجوع إلى الموردين
          </Link>
        }
      />
    );
  }

  const knownSupplierIds = new Set(view.suppliers.map((item) => item.id));
  const rows = view.rows.filter((row) => {
    if (isUnassigned) {
      return !row.product.supplierId || !knownSupplierIds.has(row.product.supplierId);
    }
    return row.product.supplierId === supplier?.id;
  });
  const invoices = supplier ? invoicesForSupplier(view.supplierInvoices, supplier) : [];
  const payments = supplier ? paymentsForSupplier(view.supplierPayments, supplier.id) : [];
  const outstanding = supplierOutstanding(invoices);
  const paidTotal = supplierPaymentsTotal(invoices);
  const pieces = rows.reduce((sum, row) => sum + row.stock, 0);
  const stockValue = rows.reduce((sum, row) => sum + row.product.pricePiastres * Math.max(0, row.stock), 0);
  const invoiceNumberById = new Map(invoices.map((invoice) => [invoice.id, invoice.number]));
  const activePaymentInvoice = paymentInvoice
    ? view.supplierInvoices.find((invoice) => invoice.id === paymentInvoice.id) ?? paymentInvoice
    : undefined;
  const activeReturnInvoice = returnInvoice
    ? view.supplierInvoices.find((invoice) => invoice.id === returnInvoice.id) ?? returnInvoice
    : undefined;
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const supplierReturns = view.supplierReturns.filter(
    (record) =>
      invoiceIds.has(record.invoiceId) ||
      (supplier?.id !== undefined && record.supplierId === supplier.id),
  );

  return (
    <div className="space-y-5">
      <Link
        to="/shop/suppliers"
        className="inline-flex items-center gap-1 text-sm font-bold text-cash underline underline-offset-4"
      >
        <Icon name="chevronRight" size={16} />
        كل الموردين
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold">
            {isUnassigned ? "منتجات بدون مورد" : supplier!.name}
          </h2>
          {isUnassigned ? (
            <p className="mt-1 max-w-xl text-sm text-ink-3">
              منتجات مسجلة بدون مورد. يمكنك إسناد أي منتج لمورد من صفحة تعديل المنتج.
            </p>
          ) : (
            <>
              {supplier!.phone && (
                <p dir="ltr" className="mt-1 text-start text-sm font-semibold text-ink-2">
                  {supplier!.phone}
                </p>
              )}
              {supplier!.note && <p className="mt-1 max-w-xl text-sm text-ink-3">{supplier!.note}</p>}
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {supplier && (
            <Button type="button" variant="secondary" className="h-10" onClick={() => setEditSupplierOpen(true)}>
              <Icon name="edit" size={15} />
              تعديل المورد
            </Button>
          )}
          <Button
            type="button"
            variant={supplier ? "secondary" : "primary"}
            className="h-10"
            onClick={() => setProductFormOpen(true)}
          >
            <Icon name="plus" size={16} />
            إضافة منتج
          </Button>
          {supplier && (
            <Button type="button" variant="primary" className="h-10" onClick={() => setInvoiceOpen(true)}>
              <Icon name="plus" size={16} />
              فاتورة مورد
            </Button>
          )}
        </div>
      </div>

      <section aria-label="إجماليات المورد" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label={isUnassigned ? "منتجات بدون مورد" : "منتجات المورد"}
          amount={`${rows.length}`}
          tone="brand"
          icon="box"
          sub={`${pieces} قطعة`}
        />
        <SummaryCard
          label="قيمة المخزون"
          amount={formatEgp(stockValue)}
          tone="cash"
          icon="chart"
          sub="بسعر البيع"
        />
        {supplier && (
          <>
            <SummaryCard
              label="المستحق للمورد"
              amount={outstanding < 0 ? `${formatEgp(Math.abs(outstanding))} لك` : formatEgp(outstanding)}
              tone={outstanding > 0 ? "neg" : "pos"}
              icon="wallet"
              sub={outstanding < 0 ? "رصيد دائن بعد المرتجعات" : "المتبقي من الفواتير الآجلة"}
            />
            <SummaryCard
              label="المدفوع للمورد"
              amount={formatEgp(paidTotal)}
              tone="cash"
              icon="receipt"
              sub="يُخصم من الدرج اليومي عند السداد"
            />
          </>
        )}
      </section>

      {/* Products */}
      <section aria-labelledby="supplier-products-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="supplier-products-heading" className="text-lg font-extrabold">
            {isUnassigned ? "المنتجات بدون مورد" : "منتجات المورد"}{" "}
            <span className="text-sm font-bold text-ink-3">({rows.length})</span>
          </h2>
          <Button type="button" variant="quiet" className="h-9" onClick={() => setProductFormOpen(true)}>
            <Icon name="plus" size={14} />
            إضافة منتج جديد
          </Button>
        </div>
        {rows.length === 0 ? (
          <p className="rounded-lg border border-line bg-card px-4 py-4 text-sm text-ink-3">
            {isUnassigned ? "لا توجد منتجات بدون مورد." : "لا توجد منتجات مرتبطة بهذا المورد بعد — أضف أول منتج من هنا."}
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-card" aria-label="منتجات المورد">
            {rows.map(({ product, stock, status }) => (
              <li key={product.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-44 flex-1">
                  <p className="font-bold">{product.name}</p>
                  <p dir="ltr" className="mt-0.5 text-start font-mono text-xs text-ink-3">
                    {product.barcode}
                  </p>
                </div>
                <div className="text-end">
                  <p className="bidi text-lg font-extrabold">{stock} قطعة</p>
                  <p className="bidi text-xs text-ink-3">{formatEgp(product.pricePiastres)} للقطعة</p>
                  {(product.costPiastres ?? 0) > 0 && (
                    <p className="bidi text-[11px] text-ink-3">جملة: {formatEgp(product.costPiastres ?? 0)}</p>
                  )}
                </div>
                <StockBadge status={status} />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="quiet"
                    className="h-9 px-3"
                    onClick={() => setStockTarget({ product, mode: "in" })}
                  >
                    <Icon name="plus" size={14} />
                    إدخال
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9 px-3"
                    onClick={() => setStockTarget({ product, mode: "count" })}
                  >
                    <Icon name="list" size={14} />
                    جرد
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {supplier && (
        <>
          {/* Deferred invoices */}
          <section aria-labelledby="supplier-invoices-heading" className="space-y-3">
            <h2 id="supplier-invoices-heading" className="text-lg font-extrabold">
              الفواتير والمبالغ الآجلة <span className="text-sm font-bold text-ink-3">({invoices.length})</span>
            </h2>
            {invoices.length === 0 ? (
              <p className="rounded-lg border border-line bg-card px-4 py-4 text-sm text-ink-3">
                لا توجد فواتير مسجلة لهذا المورد بعد. سجّل فاتورة مورد وأدخل المنتجات والكميات، وحدد تاريخ استحقاق
                للمبلغ المؤجل إن أردت.
              </p>
            ) : (
              <ul className="space-y-3" aria-label="فواتير المورد">
                {invoices.map((invoice) => {
                  const overdue = invoice.remainingPiastres > 0 && invoice.dueDateIso !== undefined &&
                    Date.parse(invoice.dueDateIso) < Date.now();
                  const returnedTotal = invoice.returnedPiastres ?? 0;
                  const canReturn = supplierReturnableLines(invoice, view.supplierReturns).length > 0;
                  return (
                    <li key={invoice.id} className="rounded-lg border border-line bg-card p-4 shadow-card">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-extrabold">
                            فاتورة <span className="bidi">#{invoice.number}</span>
                            {invoice.reference ? ` · ${invoice.reference}` : ""}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-3">
                            بتاريخ {formatDate(invoice.createdAtIso)} · {invoice.lines.length} صنف ·{" "}
                            {invoice.lines.reduce((sum, line) => sum + line.qty, 0)} قطعة
                          </p>
                          <p className="mt-1 line-clamp-2 text-xs text-ink-3">
                            {invoice.lines.map((line) => `${line.name} ×${line.qty}`).join(" · ")}
                          </p>
                        </div>
                        <div className="text-end">
                          {invoice.dueDateIso ? (
                            <p className={`text-xs font-bold ${overdue ? "text-neg" : "text-ink-3"}`}>
                              {overdue ? "متأخر الاستحقاق منذ " : "تاريخ الاستحقاق: "}
                              <span className="bidi">{formatDate(invoice.dueDateIso)}</span>
                            </p>
                          ) : (
                            <p className="text-xs text-ink-3">بدون تاريخ استحقاق محدد</p>
                          )}
                          {invoice.remainingPiastres < 0 ? (
                            <span className="mt-1 inline-block rounded-full bg-pos-bg px-3 py-1 text-xs font-bold text-pos">
                              رصيد دائن لك
                            </span>
                          ) : invoice.remainingPiastres > 0 ? (
                            <span className="mt-1 inline-block rounded-full bg-neg-bg px-3 py-1 text-xs font-bold text-neg">
                              آجلة / غير مسددة بالكامل
                            </span>
                          ) : (
                            <span className="mt-1 inline-block rounded-full bg-pos-bg px-3 py-1 text-xs font-bold text-pos">
                              مسددة
                            </span>
                          )}
                        </div>
                      </div>

                      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
                        <div className="rounded-md bg-page p-2.5">
                          <dt className="text-xs text-ink-3">الإجمالي</dt>
                          <dd className="bidi font-extrabold text-ink">{formatEgp(invoice.totalPiastres)}</dd>
                        </div>
                        <div className="rounded-md bg-page p-2.5">
                          <dt className="text-xs text-ink-3">المدفوع</dt>
                          <dd className="bidi font-extrabold text-pos">{formatEgp(invoice.paidPiastres)}</dd>
                        </div>
                        <div className="rounded-md bg-page p-2.5">
                          <dt className="text-xs text-ink-3">المرتجع</dt>
                          <dd className="bidi font-extrabold text-ink-2">{formatEgp(returnedTotal)}</dd>
                        </div>
                        <div className="rounded-md bg-page p-2.5">
                          <dt className="text-xs text-ink-3">المتبقي</dt>
                          <dd className={`bidi font-extrabold ${invoice.remainingPiastres > 0 ? "text-neg" : "text-pos"}`}>
                            {invoice.remainingPiastres < 0
                              ? `لك ${formatEgp(Math.abs(invoice.remainingPiastres))}`
                              : formatEgp(invoice.remainingPiastres)}
                          </dd>
                        </div>
                      </dl>

                      {(invoice.remainingPiastres > 0 || canReturn) && (
                        <div className="mt-3 flex flex-wrap justify-end gap-2">
                          {canReturn && (
                            <Button
                              type="button"
                              variant="secondary"
                              className="h-10"
                              onClick={() => setReturnInvoice(invoice)}
                            >
                              <Icon name="restore" size={15} />
                              مرتجع بضاعة
                            </Button>
                          )}
                          {invoice.remainingPiastres > 0 && (
                            <Button
                              type="button"
                              variant="primary"
                              className="h-10"
                              onClick={() => setPaymentInvoice(invoice)}
                            >
                              <Icon name="wallet" size={15} />
                              سداد دفعة
                            </Button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Payment history */}
          <section aria-labelledby="supplier-payments-heading" className="space-y-3">
            <h2 id="supplier-payments-heading" className="text-lg font-extrabold">
              سجل المدفوعات <span className="text-sm font-bold text-ink-3">({payments.length})</span>
            </h2>
            {payments.length === 0 ? (
              <p className="rounded-lg border border-line bg-card px-4 py-4 text-sm text-ink-3">
                لا توجد دفعات مسجلة للمورد بعد.
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-card" aria-label="سجل مدفوعات المورد">
                {payments.map((payment) => (
                  <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-bold">
                        دفعة
                        {payment.invoiceId && invoiceNumberById.get(payment.invoiceId) !== undefined
                          ? ` على فاتورة #${invoiceNumberById.get(payment.invoiceId)}`
                          : ""}
                      </p>
                      <p className="text-xs text-ink-3">{formatDateTime(payment.createdAtIso)} · تُخصم من الدرج اليومي</p>
                      {payment.note && <p className="mt-1 text-xs text-ink-2">{payment.note}</p>}
                    </div>
                    <p className="bidi shrink-0 font-extrabold text-neg">{formatEgp(payment.amountPiastres)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Supplier return history */}
          <section aria-labelledby="supplier-returns-heading" className="space-y-3">
            <h2 id="supplier-returns-heading" className="text-lg font-extrabold">
              مرتجعات المورد <span className="text-sm font-bold text-ink-3">({supplierReturns.length})</span>
            </h2>
            {supplierReturns.length === 0 ? (
              <p className="rounded-lg border border-line bg-card px-4 py-4 text-sm text-ink-3">
                لا توجد مرتجعات مسجلة للمورد بعد.
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-card" aria-label="سجل مرتجعات المورد">
                {supplierReturns.map((record) => (
                  <li key={record.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-bold">
                        مرتجع <span className="bidi">#{record.number}</span>
                        {invoiceNumberById.get(record.invoiceId) !== undefined
                          ? ` على فاتورة #${invoiceNumberById.get(record.invoiceId)}`
                          : ""}
                      </p>
                      <p className="text-xs text-ink-3">
                        {formatDateTime(record.createdAtIso)} · يُخصم من المخزون ورأس المال والمستحق للمورد
                      </p>
                      <p className="mt-1 line-clamp-2 text-xs text-ink-2">
                        {record.lines.map((line) => `${line.name} ×${line.qty}`).join(" · ")}
                      </p>
                      {record.note && <p className="mt-1 text-xs text-ink-3">{record.note}</p>}
                    </div>
                    <p className="bidi shrink-0 font-extrabold text-pos">−{formatEgp(record.totalPiastres)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <StockDialog
        open={Boolean(stockTarget)}
        mode={stockTarget?.mode ?? "in"}
        product={stockTarget?.product}
        stock={rows.find((row) => row.product.id === stockTarget?.product.id)?.stock ?? 0}
        onClose={() => setStockTarget(undefined)}
      />

      <ProductFormDialog
        open={productFormOpen}
        defaultSupplierId={supplier?.id}
        onClose={() => setProductFormOpen(false)}
      />

      {supplier && (
        <>
          <SupplierInvoiceDialog
            open={invoiceOpen}
            supplierId={supplier.id}
            onClose={() => setInvoiceOpen(false)}
          />
          <SupplierFormDialog
            open={editSupplierOpen}
            supplier={supplier}
            onClose={() => setEditSupplierOpen(false)}
          />
          <SupplierPaymentDialog
            open={Boolean(paymentInvoice)}
            invoice={activePaymentInvoice}
            supplierName={supplier.name}
            onClose={() => setPaymentInvoice(undefined)}
          />
          <SupplierReturnDialog
            open={Boolean(returnInvoice)}
            invoice={activeReturnInvoice}
            returns={view.supplierReturns}
            supplierName={supplier.name}
            onClose={() => setReturnInvoice(undefined)}
          />
        </>
      )}
    </div>
  );
}
