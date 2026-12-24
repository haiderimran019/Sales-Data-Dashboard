import { lazy, Suspense } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { LoadingState } from "./components/EmptyState";
import { AppShell } from "./components/AppShell";
import { DataProvider } from "./context/DataContext";
import { AuthProvider } from "./context/AuthContext";
import { CustomersPage } from "./pages/CustomersPage";
import { InsightsPage } from "./pages/InsightsPage";
import { OverviewPage } from "./pages/OverviewPage";
import { ProductsPage } from "./pages/ProductsPage";
import { ProfitabilityPage } from "./pages/ProfitabilityPage";
import { QualityPage } from "./pages/QualityPage";
import { SalesPage } from "./pages/SalesPage";
import { HistoryPage } from "./pages/HistoryPage";
import { AddDataPage } from "./pages/AddDataPage";
import { ForecastingPage } from "./pages/ForecastingPage";
import { AIAnalystPage } from "./pages/AIAnalystPage";
import { DashboardStudioPage } from "./pages/DashboardStudioPage";

// The editor and the DuckDB engine only load when someone opens the page.
const SqlPage = lazy(() => import("./pages/SqlPage").then((page) => ({ default: page.SqlPage })));

export default function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <DataProvider>
          <AppShell>
            <Routes>
              <Route path="/" element={<DashboardStudioPage />} />
              <Route path="/retail-overview" element={<OverviewPage />} />
              <Route path="/sales" element={<SalesPage />} />
              <Route path="/profitability" element={<ProfitabilityPage />} />
              <Route path="/customers" element={<CustomersPage />} />
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/insights" element={<InsightsPage />} />
              <Route path="/ai-analyst" element={<AIAnalystPage />} />
              <Route path="/forecasting" element={<ForecastingPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/sql" element={<Suspense fallback={<LoadingState />}><SqlPage /></Suspense>} />
              <Route path="/quality" element={<QualityPage />} />
              <Route path="/add-data" element={<AddDataPage />} />
            </Routes>
          </AppShell>
        </DataProvider>
      </AuthProvider>
    </HashRouter>
  );
}
