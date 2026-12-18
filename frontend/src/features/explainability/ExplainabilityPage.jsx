import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BrainCircuit, ChevronDown, ChevronUp, ShieldAlert, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../../services/api";
import { Badge, Card, EmptyState, ErrorBanner, LoadingSpinner } from "../../components/ui/Primitives";
import { formatCurrency, formatPct } from "../../utils/formatters";

const TOOLTIP_STYLE = {
  backgroundColor: "#0c1425",
  border: "1px solid #1e293b",
  borderRadius: "12px",
  color: "#f1f5f9",
  fontSize: "12px",
};

export function ExplainabilityPage() {
  const [selectedId, setSelectedId] = useState("");
  const [expandedSku, setExpandedSku] = useState(null);

  const { data: prodData } = useQuery({ queryKey: ["products"], queryFn: () => api.getProducts() });
  const { data: globalExp, isLoading, error } = useQuery({
    queryKey: ["explain-global"],
    queryFn: api.getGlobalExplainability,
  });

  const products = prodData?.products || [];
  const activeId = selectedId || products[0]?.id || "";

  const { data: skuExp, isLoading: skuLoading } = useQuery({
    queryKey: ["explain-product", activeId],
    queryFn: () => api.getProductExplainability(activeId),
    enabled: Boolean(activeId),
  });

  if (isLoading) {
    return <LoadingSpinner label="Loading model explainability..." />;
  }

  if (error) {
    return <ErrorBanner message={error.message} />;
  }

  if (!globalExp?.available) {
    return (
      <EmptyState
        title="Explainable AI Not Ready"
        description="Train the AI forecasting model first to inspect global permutation importances, SKU demand drivers, and decision insights."
      />
    );
  }

  const riskExp = skuExp?.risk_explanation;
  const reorderExp = skuExp?.reorder_explanation;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-white tracking-tight">Explainable AI &amp; Decision Insights</h1>
            <Badge variant={globalExp.is_demo ? "DEMO" : "LIVE"}>
              {globalExp.is_demo ? "SYNTHETIC DEMO DATA" : "LIVE DATA"}
            </Badge>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Method: {globalExp.explanation_method} ({globalExp.algorithm})
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="Global Model Drivers (Bucketed)" subtitle="Permutation importance on chronological holdout">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={globalExp.bucket_importances || []} layout="vertical" margin={{ left: 30 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  tickFormatter={(v) => formatPct(v * 100, 0)}
                  tick={{ fontSize: 11, fill: "#94a3b8" }}
                  stroke="#334155"
                />
                <YAxis type="category" dataKey="bucket" width={155} tick={{ fontSize: 11, fill: "#cbd5e1" }} stroke="#334155" />
                <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => formatPct(v * 100, 1)} />
                <Bar dataKey="importance" fill="#14b8a6" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-800/80">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Top Model Features
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {(globalExp.top_features || []).slice(0, 6).map((f) => (
                <div
                  key={f.feature}
                  className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#111c33] border border-slate-800"
                >
                  <span className="font-mono text-slate-300 truncate">{f.feature}</span>
                  <span className="font-semibold text-teal-400">{formatPct(f.importance * 100, 1)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card
          title="Per-SKU Forecast Attribution"
          subtitle="Recent sales vs. predicted demand & bucket contributions"
          action={
            <select
              value={activeId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-[#111c33] border border-slate-700 rounded-xl text-slate-100"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
              ))}
            </select>
          }
        >
          {skuLoading ? (
            <LoadingSpinner label="Computing SKU attributions..." />
          ) : skuExp?.available ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-3 rounded-xl bg-[#111c33] border border-slate-800">
                  <p className="text-slate-400">Recent 7d Avg</p>
                  <p className="text-sm font-bold text-white mt-0.5">{skuExp.recent_7d_avg} /day</p>
                </div>
                <div className="p-3 rounded-xl bg-[#111c33] border border-slate-800">
                  <p className="text-slate-400">Predicted Avg</p>
                  <p className="text-sm font-bold text-teal-400 mt-0.5">{skuExp.avg_predicted_daily} /day</p>
                </div>
                <div className="p-3 rounded-xl bg-[#111c33] border border-slate-800">
                  <p className="text-slate-400">Demand Delta</p>
                  <p className={`text-sm font-bold mt-0.5 ${skuExp.demand_delta >= 0 ? "text-teal-400" : "text-rose-400"}`}>
                    {skuExp.demand_delta >= 0 ? `+${skuExp.demand_delta}` : skuExp.demand_delta} ({skuExp.demand_delta_pct}%)
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-300 bg-[#111c33] p-3 rounded-xl border border-slate-800 leading-relaxed">
                {skuExp.forecast_narrative}
              </p>

              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={skuExp.avg_buckets || []} layout="vertical" margin={{ left: 30 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: "#94a3b8" }} stroke="#334155" />
                    <YAxis type="category" dataKey="bucket" width={155} tick={{ fontSize: 11, fill: "#cbd5e1" }} stroke="#334155" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="avg_daily_impact" radius={[0, 6, 6, 0]}>
                      {(skuExp.avg_buckets || []).map((entry, idx) => (
                        <Cell key={idx} fill={entry.avg_daily_impact >= 0 ? "#14b8a6" : "#f43f5e"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-8 text-center">Select a product with forecast data.</p>
          )}
        </Card>
      </div>

      {skuExp?.available && (riskExp || reorderExp) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {riskExp && (
            <Card
              title="Stockout Risk Explanation"
              subtitle={`${skuExp.product.sku} — ${skuExp.product.name}`}
              action={<Badge variant={riskExp.stockout_risk}>{riskExp.stockout_risk} ({riskExp.urgency})</Badge>}
            >
              <div className="space-y-3 text-xs">
                <p className="text-slate-200 leading-relaxed">{riskExp.reason}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">On Hand</p>
                    <p className="font-bold text-white mt-0.5">{riskExp.current_stock}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">Days Remaining</p>
                    <p className="font-bold text-white mt-0.5">{riskExp.days_of_cover}d</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">Lead Time</p>
                    <p className="font-bold text-white mt-0.5">{riskExp.lead_time_days}d</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">Forecast Demand</p>
                    <p className="font-bold text-teal-400 mt-0.5">{riskExp.forecasted_demand_horizon}</p>
                  </div>
                </div>
              </div>
            </Card>
          )}

          {reorderExp && (
            <Card
              title="Reorder Calculation Breakdown"
              subtitle="Consistent with Phase 5 inventory intelligence"
              action={<TrendingUp className="w-4 h-4 text-teal-400" />}
            >
              <div className="space-y-3 text-xs">
                <p className="text-slate-200 leading-relaxed">{reorderExp.reason}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">Lead Demand</p>
                    <p className="font-bold text-white mt-0.5">{reorderExp.lead_time_demand}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">Safety Stock</p>
                    <p className="font-bold text-white mt-0.5">{reorderExp.safety_stock}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">Reorder Point</p>
                    <p className="font-bold text-blue-400 mt-0.5">{reorderExp.reorder_point}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800">
                    <p className="text-slate-400">Suggested Order</p>
                    <p className="font-bold text-teal-400 mt-0.5">
                      {reorderExp.suggested_order_qty} ({formatCurrency(reorderExp.estimated_order_cost)})
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      <Card
        title="AI Decision Insights"
        subtitle="Store-wide priority inventory concerns & rationale (click a row to inspect SKU details)"
        action={<BrainCircuit className="w-4 h-4 text-teal-400" />}
      >
        <div className="divide-y divide-slate-800/80">
          {(globalExp.decision_insights || []).map((ins) => {
            const isOpen = expandedSku === ins.product_id;
            return (
              <div key={ins.product_id} className="py-3">
                <button
                  type="button"
                  onClick={() => {
                    setExpandedSku(isOpen ? null : ins.product_id);
                    setSelectedId(String(ins.product_id));
                  }}
                  className="w-full flex flex-wrap items-center justify-between gap-3 text-left text-xs hover:bg-slate-800/30 p-2 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {ins.product_name} <span className="text-slate-400 font-mono ml-1">{ins.sku}</span>
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{ins.risk_reason}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <Badge variant={ins.stockout_risk}>{ins.stockout_risk}</Badge>
                    <span className="text-slate-300">Order: <strong className="text-teal-400">{ins.suggested_order_qty}</strong></span>
                    {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </div>
                </button>
                {isOpen && (
                  <div className="mt-2 ml-7 p-3 rounded-xl bg-[#111c33] border border-slate-800 text-xs text-slate-300 space-y-1">
                    <p><strong className="text-white">Category:</strong> {ins.category_name} • <strong className="text-white">On Hand:</strong> {ins.current_stock} • <strong className="text-white">Cover:</strong> {ins.days_of_cover}d</p>
                    <p><strong className="text-white">Reorder Rationale:</strong> {ins.reorder_reason}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
