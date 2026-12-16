import { useEffect, useState } from "react";
import { ThemeProvider } from "./components/theme/ThemeProvider";
import { Layout } from "./components/layout/Layout.tsx";
import { Dashboard } from "./pages/Dashboard.tsx";
import { POS } from "./pages/POS.tsx";
import { Settings } from "./pages/Settings.tsx";
import { Login } from "./pages/auth/Login.tsx";
import { SalesHistory } from "./pages/SalesHistory.tsx";
import { Inventory } from "./pages/Inventory.tsx";
import { Reports } from "./pages/Reports.tsx";
import { PurchaseOrders } from "./pages/PurchaseOrders.tsx";
import Customers from "./pages/Customers.tsx";

import { useAuthStore } from "./store/useAuthStore";
import { syncService } from "./services/syncService";
import { UpdateBanner } from "./components/layout/UpdateBanner";
import { SubscriptionBanner } from "./components/layout/SubscriptionBanner";
import { useBusinessProfileStore } from "./store/useBusinessProfileStore";
import { useLicenseStore } from "./store/useLicenseStore";

function App() {
  const { isAuthenticated, currentStaff, refreshPermissions } = useAuthStore();
  const [currentPage, setCurrentPage] = useState("dashboard");
  const [pageParams, setPageParams] = useState<any>(null);
  const hydrateBusinessProfile = useBusinessProfileStore((state) => state.hydrate);
  const hydrateLicense = useLicenseStore((state) => state.hydrate);

  useEffect(() => {
    void hydrateLicense();
  }, [hydrateLicense]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void hydrateBusinessProfile();
    void hydrateLicense();
    void refreshPermissions();
  }, [hydrateBusinessProfile, hydrateLicense, refreshPermissions, isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated && currentStaff?.role === "cashier") setCurrentPage("pos");
  }, [currentStaff?.role, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    syncService.start();
    return () => syncService.stop();
  }, [isAuthenticated]);

  const handleNavigate = (page: string, params?: any) => {
    setCurrentPage(page);
    setPageParams(params);
  };

  const renderPage = () => {
    switch (currentPage) {
      case "dashboard":
        return <Dashboard onNavigate={handleNavigate} />;
      case "pos":
        return <POS />;
      case "settings":
        return <Settings initialTab={pageParams?.activeTab} />;
      case "sales-history":
        return <SalesHistory onPageChange={setCurrentPage} />;
      case "inventory":
        return <Inventory />;
      case "purchase-orders":
        return <PurchaseOrders />;
      case "reports":
        return <Reports />;
      case "customers":
        return <Customers />;
      default:
        return <Dashboard onNavigate={handleNavigate} />;
    }
  };

  return (
    <ThemeProvider>
      <UpdateBanner />
      <SubscriptionBanner onOpenLicense={() => handleNavigate("settings", { activeTab: "license" })} />
      {!isAuthenticated ? (
        <Login />
      ) : (
        <Layout currentPage={currentPage} onPageChange={handleNavigate}>
          {renderPage()}
        </Layout>
      )}
    </ThemeProvider>
  );
}

export default App;
