import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppShell } from "./components/layout/AppShell";
import { DashboardPage } from "./features/dashboard/DashboardPage";
import { ProductsPage } from "./features/products/ProductsPage";
import { SalesPage } from "./features/sales/SalesPage";
import { ForecastingPage } from "./features/forecasting/ForecastingPage";
import { StockoutRiskPage } from "./features/inventory/StockoutRiskPage";
import { InventoryPage } from "./features/inventory/InventoryPage";
import { ExplainabilityPage } from "./features/explainability/ExplainabilityPage";
import { SimulatorPage } from "./features/simulator/SimulatorPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      retry: 1,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/sales" element={<SalesPage />} />
            <Route path="/forecasting" element={<ForecastingPage />} />
            <Route path="/stockout-risk" element={<StockoutRiskPage />} />
            <Route path="/reorder" element={<InventoryPage />} />
            <Route path="/inventory" element={<Navigate to="/reorder" replace />} />
            <Route path="/explainability" element={<ExplainabilityPage />} />
            <Route path="/simulator" element={<SimulatorPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
