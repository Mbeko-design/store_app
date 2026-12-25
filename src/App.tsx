import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { AppShell } from "./components/AppShell";
import { AuthProvider, LockScreen, useAuth } from "./components/AuthGate";
import { BackupSyncBridge } from "./components/BackupSyncBridge";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Icon } from "./components/Icon";
import { ToastProvider } from "./components/Toast";
import { AccountDetailsPage } from "./pages/AccountDetailsPage";
import { AccountsPage } from "./pages/AccountsPage";
import { AccountsSummaryPage } from "./pages/AccountsSummaryPage";
import { AddOperationPage } from "./pages/AddOperationPage";
import { CategoryHistoryPage } from "./pages/CategoryHistoryPage";
import { DeficitMeterPage } from "./pages/DeficitMeterPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ShopDashboardPage } from "./pages/ShopDashboardPage";
import { ProductsPage } from "./pages/ProductsPage";
import { PosPage } from "./pages/PosPage";
import { InventoryPage } from "./pages/InventoryPage";
import { SalesPage } from "./pages/SalesPage";
import { ReturnsPage } from "./pages/ReturnsPage";
import { ExpensesPage } from "./pages/ExpensesPage";
import { CouponsPage } from "./pages/CouponsPage";
import { ShopCashPage } from "./pages/ShopCashPage";
import { SuppliersPage } from "./pages/SuppliersPage";
import { SupplierDetailsPage } from "./pages/SupplierDetailsPage";
import { isUnlockedRoute } from "./validation/password";

/** Content (error-boundary wrapped). */
function Page() {
  return (
    <ErrorBoundary>
      <RoutesContent />
    </ErrorBoundary>
  );
}

function RoutesContent() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/shop/pos" replace />} />
      <Route path="/accounts" element={<AccountsPage />} />
      <Route path="/accounts/:id" element={<AccountDetailsPage />} />
      <Route path="/history/:category" element={<CategoryHistoryPage />} />
      <Route path="/add" element={<AddOperationPage />} />
      <Route path="/summary" element={<AccountsSummaryPage />} />
      <Route path="/deficit" element={<DeficitMeterPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/shop" element={<ShopDashboardPage />} />
      <Route path="/shop/products" element={<ProductsPage />} />
      <Route path="/shop/pos" element={<PosPage />} />
      <Route path="/shop/inventory" element={<InventoryPage />} />
      <Route path="/shop/sales" element={<SalesPage />} />
      <Route path="/shop/expenses" element={<ExpensesPage />} />
      <Route path="/shop/coupons" element={<CouponsPage />} />
      <Route path="/shop/returns" element={<ReturnsPage />} />
      <Route path="/shop/cash" element={<ShopCashPage />} />
      <Route path="/shop/suppliers" element={<SuppliersPage />} />
      <Route path="/shop/suppliers/:id" element={<SupplierDetailsPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function AppContent() {
  const { unlocked } = useAuth();
  const location = useLocation();
  // The app always opens on the POS screen.
  if (location.pathname === "/") return <Navigate to="/shop/pos" replace />;
  const canOpen = unlocked || isUnlockedRoute(location.pathname);

  if (!canOpen) {
    return <LockScreen />;
  }

  return (
    <>
      <BackupSyncBridge />
      <AppShell>
        <Page />
      </AppShell>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
