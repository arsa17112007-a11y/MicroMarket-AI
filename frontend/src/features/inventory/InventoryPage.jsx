import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ClipboardCheck, DollarSign, PackagePlus, X } from "lucide-react";
import { api } from "../../services/api";
import { Badge, Card, EmptyState, ErrorBanner, KpiCard, LoadingSpinner } from "../../components/ui/Primitives";
import { formatCurrency, formatNumber } from "../../utils/formatters";

export function InventoryPage() {
  const qc = useQueryClient();
  const [riskFilter, setRiskFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["recommendations", riskFilter, statusFilter],
    queryFn: () =>
      api.getRecommendations({
        ...(riskFilter ? { risk: riskFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      }),
  });

  const actionMut = useMutation({
    mutationFn: ({ id, action }) => api.actOnRecommendation(id, action),
    onSuccess: () => {
      setErrorMsg("");
      qc.invalidateQueries();
    },
    onError: (e) => setErrorMsg(e.message),
  });

  const recs = data?.recommendations || [];
  const isDemo = recs[0]?.is_demo === 1;
  const pendingOrders = recs.filter((r) => r.status === "PENDING" && r.suggested_order_qty > 0);
  const totalOrderCost = pendingOrders.reduce((acc, r) => acc + Number(r.estimated_order_cost || 0), 0);
  const totalOrderUnits = pendingOrders.reduce((acc, r) => acc + Number(r.suggested_order_qty || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-white tracking-tight">Smart Reorder Recommendations</h1>
            {recs.length > 0 && (
              <Badge variant={isDemo ? "DEMO" : "LIVE"}>{isDemo ? "SYNTHETIC DEMO DATA" : "LIVE DATA"}</Badge>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            AI-driven Reorder Points, Safety Stock (95% service level), and Perishable Spoilage Caps (manual approval required)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-[#111c33] border border-slate-700 rounded-xl text-slate-100"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="ORDERED">Ordered</option>
            <option value="DISMISSED">Dismissed</option>
          </select>
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-[#111c33] border border-slate-700 rounded-xl text-slate-100"
          >
            <option value="">All Stockout Risks</option>
            <option value="CRITICAL">Critical Only</option>
            <option value="HIGH">High Only</option>
            <option value="MEDIUM">Medium Only</option>
            <option value="LOW">Low Only</option>
          </select>
        </div>
      </div>

      <ErrorBanner message={errorMsg || error?.message} onDismiss={() => setErrorMsg("")} />

      {isLoading ? (
        <LoadingSpinner label="Loading reorder recommendations..." />
      ) : recs.length === 0 && !riskFilter && !statusFilter ? (
        <EmptyState
          title="No Inventory Recommendations Yet"
          description="Train the AI forecasting model first so MicroMarket AI can compute Reorder Points, Safety Stock, and Suggested Order Quantities."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiCard label="Pending Reorders" value={pendingOrders.length} hint="SKUs below reorder point" icon={ClipboardCheck} tone="warning" />
            <KpiCard label="Recommended Units" value={totalOrderUnits} hint="Adjusted for MOQ & shelf life" icon={PackagePlus} />
            <KpiCard label="Estimated Order Cost" value={formatCurrency(totalOrderCost)} hint="Total wholesale spend" icon={DollarSign} tone="success" />
          </div>

          <Card title="Procurement & Restock Queue" subtitle="Inventory is only updated when you explicitly approve a recommendation">
            <div tabIndex={0} role="region" aria-label="Reorder recommendations table" className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#111c33] text-slate-300 border-y border-slate-800 z-10">
                  <tr>
                    <th className="py-3 px-3 font-semibold">SKU / Product</th>
                    <th className="py-3 px-3 font-semibold text-right">Stock</th>
                    <th className="py-3 px-3 font-semibold text-right">Predicted Demand</th>
                    <th className="py-3 px-3 font-semibold text-right">Order Qty</th>
                    <th className="py-3 px-3 font-semibold text-right">Est. Cost</th>
                    <th className="py-3 px-3 font-semibold">Urgency</th>
                    <th className="py-3 px-3 font-semibold">Recommendation Rationale</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {recs.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        No reorder recommendations match the selected status or risk filter.
                      </td>
                    </tr>
                  ) : (
                    recs.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-3">
                        <p className="font-semibold text-white">{r.product_name}</p>
                        <p className="text-[11px] text-slate-400">{r.sku} • {r.supplier_name || r.category_name}</p>
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-white">{r.current_stock}</td>
                      <td className="py-3 px-3 text-right text-slate-300">
                        {formatNumber(r.forecasted_demand_horizon, 1)} ({r.horizon_days}d)
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-teal-400">{r.suggested_order_qty}</td>
                      <td className="py-3 px-3 text-right text-slate-200">{formatCurrency(r.estimated_order_cost)}</td>
                      <td className="py-3 px-3">
                        <Badge variant={r.stockout_risk}>{r.urgency || r.stockout_risk}</Badge>
                      </td>
                      <td className="py-3 px-3 text-slate-300 max-w-xs">{r.reorder_reason}</td>
                      <td className="py-3 px-3"><Badge variant={r.status}>{r.status}</Badge></td>
                      <td className="py-3 px-3 text-right">
                        {r.status === "PENDING" ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => actionMut.mutate({ id: r.id, action: "ORDERED" })}
                              disabled={actionMut.isPending}
                              title="Approve & Restock"
                              className="p-1.5 rounded-lg bg-teal-500/15 text-teal-300 border border-teal-500/30 hover:bg-teal-500/25"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => actionMut.mutate({ id: r.id, action: "DISMISSED" })}
                              disabled={actionMut.isPending}
                              title="Dismiss"
                              className="p-1.5 rounded-lg bg-slate-800 text-slate-400 border border-slate-700 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
