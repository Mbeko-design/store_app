import { NavLink } from "react-router";
import { Icon, type IconName } from "./Icon";
import { useAuth } from "./AuthGate";

/** Separate section: shop management (phone shop) — own group with a divider. */
const SHOP_NAV: Array<{ to: string; label: string; icon: IconName; end?: boolean }> = [
  { to: "/shop/pos", label: "نقطة البيع", icon: "receipt" },
  { to: "/shop", label: "لوحة المتجر", icon: "chart", end: true },
  { to: "/shop/products", label: "المنتجات", icon: "box" },
  { to: "/shop/inventory", label: "المخزون", icon: "barcode" },
  { to: "/shop/suppliers", label: "الموردين", icon: "user" },
  { to: "/shop/sales", label: "المبيعات", icon: "table" },
  { to: "/shop/cash", label: "درج الكاش والرصيد", icon: "wallet" },
  { to: "/shop/expenses", label: "المصروفات الشخصية", icon: "wallet" },
  { to: "/shop/coupons", label: "كوبونات الخصم", icon: "barcode" },
  { to: "/shop/returns", label: "المرتجعات", icon: "receipt" },
];

const BOTTOM: Array<{ to: string; label: string; icon: IconName }> = [{ to: "/settings", label: "الإعدادات", icon: "settings" }];

/**
 * Right-side brand-red sidebar (RTL). Static on desktop (lg+), drawer below.
 * Contains: logo (بساطه تك), primary nav, settings, logout (disabled — see spec).
 */
export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { unlocked, lock } = useAuth();
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-brand/45 lg:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 right-0 z-40 flex w-64 flex-col bg-brand transition-transform duration-200 lg:static lg:w-60 lg:translate-x-0 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
        aria-label="القائمة الرئيسية"
      >
        <div className="flex items-center justify-between p-4">
          <div className="flex items-center gap-2.5">
            {/* brand mark: white logo on #E30713 — blends with the brand-red sidebar */}
            <img src="/logo.png" alt="" aria-hidden="true" className="size-9 rounded-md" />
            <span className="text-xl font-extrabold tracking-wide text-white">بساطه تك</span>
          </div>
          <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-md text-white/70 hover:bg-white/10 hover:text-white lg:hidden" aria-label="إغلاق القائمة">
            <Icon name="close" size={20} />
          </button>
        </div>

        <nav className="mt-2 flex-1 overflow-y-auto px-3" aria-label="أقسام التطبيق">
          <div>
            <p className="px-3 pb-1.5 text-[10px] font-extrabold tracking-wider text-white/45">إدارة المتجر</p>
            <div className="space-y-1">
              {SHOP_NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center gap-3 rounded-md border px-3 text-sm font-bold transition-colors ${
                      isActive ? "border-white/15 bg-white/12 text-white" : "border-transparent text-white/70 hover:bg-white/8 hover:text-white"
                    }`
                  }
                >
                  <Icon name={item.icon} size={18} />
                  {item.label}
                </NavLink>
              ))}
            </div>
          </div>
        </nav>

        <div className="space-y-1 border-t border-white/10 p-3">
          {BOTTOM.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onClose}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-md border px-3 text-sm font-bold transition-colors ${
                  isActive ? "border-white/15 bg-white/12 text-white" : "border-transparent text-white/70 hover:bg-white/8 hover:text-white"
                }`
              }
            >
              <Icon name={item.icon} size={18} />
              {item.label}
            </NavLink>
          ))}
          {unlocked && (
            <button
              type="button"
              onClick={() => {
                onClose();
                lock();
              }}
              className="flex min-h-11 w-full items-center gap-3 rounded-md border border-transparent px-3 text-sm font-bold text-white/70 hover:bg-white/8 hover:text-white"
            >
              <Icon name="logout" size={18} />
              قفل التطبيق
            </button>
          )}
          <p className="px-3 pb-1 pt-3 text-[11px] leading-relaxed text-white/45">
            دفتر محاسبة شخصي — بساطه تك لا يتصل بشبكة فودافون ولا ينفذ عمليات حقيقية.
          </p>
        </div>
      </aside>
    </>
  );
}
