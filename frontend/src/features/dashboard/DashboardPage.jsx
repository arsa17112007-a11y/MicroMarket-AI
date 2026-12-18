import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Boxes,
  DollarSign,
  Package,
  Sparkles,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Link } from "react-router-dom";
import { api } from "../../services/api";
import { Badge, Card, EmptyState, ErrorBanner, KpiCard, LoadingSpinner } from "../../components/ui/Primitives";
import { formatCurrency, formatNumber, formatPct } from "../../utils/formatters";

const TOOLTIP_STYLE = {
  backgroundColor: "#0c1425",
  border: "1px solid #1e293b",
  borderRadius: "12px",
  color: "#f1f5f9",
  fontSize: "12px",
};

export function DashboardPage() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: api.getDashboardSummary,
  });

  const { data: dailyData, error: dailyError } = useQuery({
    queryKey: ["sales-summary-dash"],
    queryFn: () => api.getDailySalesSummary(30),
  });

  const { data: recentSales, error: salesError } = useQuery({
    queryKey: ["recent-sales-dash"],
    queryFn: () => api.getSales({ limit: 6 }),
  });

  const seedMut = useMutation({
    mutationFn: () => api.seedDemo({ force: true, days: 90 }),
    onSuccess: () => qc.invalidateQueries(),
  });

  if (isLoading) {
    return <LoadingSpinner label="Loading store intelligence..." />;
  }

  if (error) {
    return <ErrorBanner message={error.message} />;
  }

  const kpis = data?.kpis || {};
  const dataMode = data?.store_meta?.data_mode || "EMPTY";

  if (dataMode === "EMPTY" || kpis.active_skus === 0) {
    return (
      <EmptyState
        title="Welcome to MicroMarket AI"
        description="Your store database is currently empty. Load the reproducible 90-day synthetic grocery demo dataset (5 categories, 15 SKUs) or import your own CSV in Products."
        action={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => seedMut.mutate()}
              disabled={seedMut.isPending}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-500 disabled:opacity-50 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              {seedMut.isPending ? "Seeding Demo Data..." : "Load 90-Day Demo Data"}
            </button>
            <Link
              to="/products"
              className="px-4 py-2.5 rounded-xl text-xs font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700"
            >
              Upload Real Products CSV
            </Link>
          </div>
        }
      />
    );
  }

  const metrics = data?.model_metrics;
  const alertsToShow = data?.top_alerts?.length ? data.top_alerts : null;
  const lowStockList = data?.low_stock_products || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Executive Store Overview</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Live database metrics across products, inventory quantities, sales records, and AI forecasts
          </p>
        </div>
        <Badge variant={dataMode}>
          {dataMode === "DEMO"
            ? data?.store_meta?.demo_label || "SYNTHETIC DEMO DATA"
            : "LIVE STORE DATA"}
        </Badge>
      </div>

      {(dailyError || salesError) && (
        <ErrorBanner message={dailyError?.message || salesError?.message} />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Products"
          value={formatNumber(kpis.active_skus)}
          hint={`${formatNumber(kpis.total_units_on_hand)} units on hand (${formatCurrency(kpis.inventory_retail_value)})`}
          icon={Package}
        />
        <KpiCard
          label="Total Sales"
          value={formatCurrency(kpis.total_revenue)}
          hint={`${formatNumber(kpis.total_units_sold)} units across ${formatNumber(kpis.total_sales_records)} records`}
          icon={DollarSign}
          tone="success"
        />
        <KpiCard
          label="30-Day Sales Summary"
          value={formatCurrency(kpis.revenue_30d)}
          hint={`${formatNumber(kpis.units_30d)} units • ${metrics ? `7d AI: ${formatCurrency(kpis.forecast_7d_revenue)}` : "Train AI for 7d forecast"}`}
          icon={Boxes}
        />
        <KpiCard
          label="Low-Stock Products"
          value={formatNumber(kpis.low_stock_count)}
          hint={
            metrics
              ? `${kpis.critical_alerts} critical AI alerts • ${kpis.spoilage_alerts} spoilage risk`
              : "At or below min order threshold"
          }
          icon={AlertTriangle}
          tone={kpis.low_stock_count > 0 || kpis.critical_alerts > 0 ? "danger" : "success"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card
          title="30-Day Historical Sales Trend"
          subtitle="Daily revenue from recorded sales transactions"
          className="lg:col-span-2"
        >
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyData?.daily_summary || []}>
                <defs>
                  <linearGradient id="tealGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#14b8a6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="sale_date" tick={{ fontSize: 10, fill: "#94a3b8" }} stroke="#334155" />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} stroke="#334155" />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(v, name) => (name === "Revenue" ? formatCurrency(v) : v)}
                />
                <Area
                  type="monotone"
                  dataKey="total_revenue"
                  name="Revenue"
                  stroke="#14b8a6"
                  fill="url(#tealGrad)"
                  strokeWidth={2.2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title={alertsToShow ? "Priority AI Alerts" : "Low-Stock Watchlist"}
          subtitle={alertsToShow ? "SKUs requiring reorder or waste mitigation" : "Products at or below min_order_qty"}
          action={
            <Link to="/stockout-risk" className="text-xs font-medium text-teal-400 hover:text-teal-300">
              Risk Matrix →
            </Link>
          }
        >
          {alertsToShow ? (
            <div className="space-y-3">
              {alertsToShow.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80 last:border-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-100 truncate">{a.product_name}</p>
                    <p className="text-[11px] text-slate-400">
                      Stock: {a.current_stock} • Cover: {a.days_of_cover}d • Order: {a.suggested_order_qty}
                    </p>
                  </div>
                  <Badge variant={a.stockout_risk}>{a.stockout_risk}</Badge>
                </div>
              ))}
            </div>
          ) : lowStockList.length > 0 ? (
            <div className="space-y-3">
              {lowStockList.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80 last:border-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-100 truncate">{p.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {p.sku} • Stock: {p.current_stock} / Min: {p.min_order_qty}
                    </p>
                  </div>
                  <Badge variant={p.current_stock === 0 ? "CRITICAL" : "HIGH"}>
                    {p.current_stock === 0 ? "OUT" : "LOW"}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-8 text-center">All products are above minimum stock thresholds.</p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card title="Category-Wise Inventory" subtitle="Current stock units on hand by category">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.category_breakdown || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="category" tick={{ fontSize: 10, fill: "#94a3b8" }} stroke="#334155" />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} stroke="#334155" />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="inventory_units" name="Units on Hand" fill="#3b82f6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title="Recent Sales Activity"
          subtitle="Latest recorded store transactions"
          action={<Activity className="w-4 h-4 text-teal-400" />}
        >
          <div className="divide-y divide-slate-800/80">
            {(recentSales?.sales || []).map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-100 truncate">{s.product_name}</p>
                  <p className="text-[11px] text-slate-400">{s.sale_date} • {s.quantity_sold} units</p>
                </div>
                <span className="font-semibold text-teal-400 shrink-0">{formatCurrency(s.revenue)}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title="AI Model Validation"
          subtitle="Chronological 14-day holdout evaluation"
          action={<BarChart3 className="w-4 h-4 text-blue-400" />}
        >
          {metrics ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#111c33] border border-slate-800">
                <p className="text-slate-400">HGBR MAE</p>
                <p className="text-lg font-bold text-white mt-0.5">{metrics.mae}</p>
                <p className="text-[10px] text-slate-500">units / day</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#111c33] border border-slate-800">
                <p className="text-slate-400">7d MA Baseline</p>
                <p className="text-lg font-bold text-slate-300 mt-0.5">{metrics.baseline_mae}</p>
                <p className="text-[10px] text-slate-500">units / day</p>
              </div>
              <div className="p-3.5 rounded-xl bg-teal-500/10 border border-teal-500/25">
                <p className="text-teal-300">AI Lift vs Baseline</p>
                <p className="text-lg font-bold text-teal-300 mt-0.5">
                  {metrics.mae_improvement_pct >= 0 ? `+${metrics.mae_improvement_pct}%` : `${metrics.mae_improvement_pct}%`}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#111c33] border border-slate-800">
                <p className="text-slate-400">Weighted MAPE</p>
                <p className="text-lg font-bold text-white mt-0.5">{formatPct(metrics.wmape)}</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-8 text-center">
              Click "Train & Refresh AI" in the top bar to evaluate model accuracy.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
