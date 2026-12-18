import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calendar, Loader2, Play, TrendingUp } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../../services/api";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  KpiCard,
  LoadingSpinner,
  SuccessBanner,
} from "../../components/ui/Primitives";
import { formatNumber, formatPct } from "../../utils/formatters";

const TOOLTIP_STYLE = {
  backgroundColor: "#0c1425",
  border: "1px solid #1e293b",
  borderRadius: "12px",
  color: "#f1f5f9",
  fontSize: "12px",
};

const HORIZON_OPTIONS = [
  { value: 7, label: "7 Days" },
  { value: 14, label: "14 Days" },
  { value: 30, label: "30 Days" },
];

export function ForecastingPage() {
  const qc = useQueryClient();
  const [selectedHorizon, setSelectedHorizon] = useState(14);
  const [categoryId, setCategoryId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const { data: catData } = useQuery({ queryKey: ["categories"], queryFn: api.getCategories });
  const { data: prodData, error: prodError } = useQuery({
    queryKey: ["products", categoryId],
    queryFn: () => api.getProducts(categoryId ? { category_id: categoryId } : {}),
  });
  const {
    data: runData,
    isLoading: runLoading,
    error: runError,
  } = useQuery({
    queryKey: ["latest-forecast"],
    queryFn: api.getLatestForecastRun,
  });

  const categories = catData?.categories || [];
  const products = prodData?.products || [];
  const activeId =
    products.some((p) => String(p.id) === String(selectedProductId))
      ? selectedProductId
      : products[0]?.id || "";

  const {
    data: skuForecast,
    isLoading: skuLoading,
    error: skuError,
  } = useQuery({
    queryKey: ["product-forecast", activeId],
    queryFn: () => api.getProductForecast(activeId),
    enabled: Boolean(activeId),
  });

  const trainMut = useMutation({
    mutationFn: (horizon) => api.trainForecasts(horizon),
    onSuccess: async (res) => {
      setErrorMsg("");
      const r = res?.run;
      setSuccessMsg(
        r
          ? `Forecast run #${r.id} generated (${r.horizon_days}-day horizon, ${r.algorithm}, wMAPE ${formatPct(r.metrics?.wmape)}).`
          : "Forecast generated successfully."
      );
      await qc.invalidateQueries();
    },
    onError: (err) => {
      setSuccessMsg("");
      setErrorMsg(err?.message || "Failed to generate demand forecast. Please check your store data and try again.");
    },
  });

  const handleRunForecast = (horizonOverride) => {
    if (trainMut.isPending) return;
    const h = typeof horizonOverride === "number" ? horizonOverride : selectedHorizon;
    setErrorMsg("");
    setSuccessMsg("");
    trainMut.mutate(h);
  };

  const run = runData?.run;
  const metrics = run?.metrics;
  const allForecasts = skuForecast?.forecasts || [];
  const visibleForecasts = allForecasts.slice(0, selectedHorizon);
  const isFallbackSku = Boolean(visibleForecasts[0]?.explanation?.is_fallback);
  const totalExpectedDemand = visibleForecasts.reduce((sum, f) => sum + Number(f.predicted_qty || 0), 0);
  const avgDailyDemand = visibleForecasts.length ? totalExpectedDemand / visibleForecasts.length : 0;
  const firstExplanation = visibleForecasts[0]?.explanation;

  const chartData = [
    ...(skuForecast?.history || []).map((h) => ({
      date: h.sale_date,
      actual: h.actual_qty,
    })),
    ...visibleForecasts.map((f) => ({
      date: f.target_date,
      predicted: f.predicted_qty,
      ...(f.explanation?.is_fallback ? {} : { lower: f.lower_bound, upper: f.upper_bound }),
    })),
  ];

  const combinedError = errorMsg || runError?.message || prodError?.message || skuError?.message || "";

  return (
    <div className="space-y-6">
      {/* Header & Primary Run Forecast Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">AI Demand Forecasting</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Global pooled HistGradientBoostingRegressor with chronological validation &amp; sparse-history fallback
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Forecast horizon" className="inline-flex rounded-lg bg-[#0c1425] border border-slate-800 p-1 text-xs">
            {HORIZON_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={trainMut.isPending}
                onClick={() => setSelectedHorizon(opt.value)}
                aria-pressed={selectedHorizon === opt.value}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors disabled:opacity-50 ${
                  selectedHorizon === opt.value
                    ? "bg-teal-600/20 text-teal-300 border border-teal-500/40"
                    : "text-slate-400 hover:text-white border border-transparent"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => handleRunForecast()}
            disabled={trainMut.isPending}
            aria-busy={trainMut.isPending}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-500 active:bg-teal-700 disabled:opacity-60 disabled:cursor-not-allowed shadow-sm shadow-teal-900/40 transition-colors"
          >
            {trainMut.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating Forecast...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Forecast</span>
              </>
            )}
          </button>
        </div>
      </div>

      <ErrorBanner message={combinedError} onDismiss={() => setErrorMsg("")} />
      <SuccessBanner message={successMsg} onDismiss={() => setSuccessMsg("")} />

      {/* Run Metadata Bar */}
      {run && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#0c1425] border border-slate-800/90 text-xs text-slate-300">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-400 shrink-0" />
            <span>
              Training Period: <strong className="text-white">{run.train_start_date}</strong> to{" "}
              <strong className="text-white">{run.train_end_date}</strong>
            </span>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span>
              Generated: <strong className="text-white">{run.created_at}</strong>
            </span>
            <Badge variant={run.is_demo ? "DEMO" : "LIVE"}>
              {run.is_demo ? "SYNTHETIC DEMO DATA" : "LIVE DATA"}
            </Badge>
          </div>
        </div>
      )}

      {/* Model Evaluation & Summary Cards */}
      {metrics && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <KpiCard
              label="Total Expected Demand"
              value={`${formatNumber(totalExpectedDemand, 1)} units`}
              hint={`${formatNumber(avgDailyDemand, 1)} units/day (${visibleForecasts.length}d view)`}
              icon={TrendingUp}
              tone="success"
            />
            <Card>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Algorithm</p>
              <p title={run.algorithm} className="text-xs font-bold text-white mt-1.5 leading-snug break-words">{run.algorithm}</p>
              <p className="text-[11px] text-slate-400 mt-1">Horizon: {run.horizon_days} days</p>
            </Card>
            <Card>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Model MAE / RMSE</p>
              <p className="text-xl font-bold text-white mt-1.5">
                {metrics.mae} <span className="text-xs font-normal text-slate-400">/ {metrics.rmse}</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-1">7d Baseline MAE: {metrics.baseline_mae}</p>
            </Card>
            <Card>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Weighted MAPE</p>
              <p className="text-xl font-bold text-white mt-1.5">{formatPct(metrics.wmape)}</p>
              <p className="text-[11px] text-slate-400 mt-1">Baseline wMAPE: {formatPct(metrics.baseline_wmape)}</p>
            </Card>
            <Card>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">AI Lift vs. Baseline</p>
              <p className={`text-xl font-bold mt-1.5 ${metrics.model_beat_baseline ? "text-teal-400" : "text-amber-400"}`}>
                {metrics.mae_improvement_pct >= 0 ? `+${metrics.mae_improvement_pct}%` : `${metrics.mae_improvement_pct}%`}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">{metrics.validation_rows} holdout rows</p>
            </Card>
          </div>
          {metrics.evaluation_note && (
            <p className="text-[11px] text-slate-400 px-1">{metrics.evaluation_note}</p>
          )}
        </div>
      )}

      {/* Main Content: Loading / Empty State / Chart */}
      {runLoading ? (
        <LoadingSpinner label="Loading latest forecast run..." />
      ) : !run ? (
        <EmptyState
          title="No Forecast Run Available"
          description={
            products.length === 0
              ? "Your store database has no products yet. Load the 90-day demo dataset from the top bar or import products and sales history first."
              : "Click 'Run Forecast' to train the Scikit-learn demand model on your historical sales and generate SKU-level predictions."
          }
          action={
            <button
              type="button"
              onClick={() => handleRunForecast()}
              disabled={trainMut.isPending}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-500 disabled:opacity-60 transition-colors"
            >
              {trainMut.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating Forecast...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Run {selectedHorizon}-Day Forecast</span>
                </>
              )}
            </button>
          }
        />
      ) : (
        <div className="space-y-6">
          {isFallbackSku && (
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Limited Reliability — Sparse History Fallback Active</p>
                <p className="text-amber-200/80 mt-0.5">
                  This SKU has fewer than 14 days of recorded sales. Predictions use a category/recent moving-average fallback and omit statistical confidence intervals.
                </p>
              </div>
            </div>
          )}

          {run.horizon_days < selectedHorizon && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-200 text-xs">
              <span>
                The saved forecast run covers <strong>{run.horizon_days} days</strong>. Click{" "}
                <strong>Run Forecast</strong> to generate a full <strong>{selectedHorizon}-day</strong> horizon.
              </span>
              <button
                type="button"
                onClick={() => handleRunForecast(selectedHorizon)}
                disabled={trainMut.isPending}
                className="px-3 py-1 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-500 disabled:opacity-50"
              >
                Generate {selectedHorizon}-Day Run
              </button>
            </div>
          )}

          <Card
            title="Historical Sales vs. Predicted Demand"
            subtitle={
              visibleForecasts.length
                ? `Showing ${visibleForecasts.length}-day forecast • Total: ${formatNumber(totalExpectedDemand, 1)} units (${formatNumber(avgDailyDemand, 1)}/day avg)`
                : "Select a product to view forecast"
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#111c33] border border-slate-700 rounded-lg text-slate-100"
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Select product"
                  value={activeId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#111c33] border border-slate-700 rounded-lg text-slate-100"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            }
          >
            {skuLoading ? (
              <LoadingSpinner label="Loading SKU forecast..." />
            ) : (
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#94a3b8" }} stroke="#334155" />
                    <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} stroke="#334155" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    {!isFallbackSku && (
                      <Area
                        type="monotone"
                        dataKey="upper"
                        stroke="none"
                        fill="#14b8a6"
                        fillOpacity={0.14}
                        name="Upper Bound (P90)"
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="actual"
                      stroke="#94a3b8"
                      strokeWidth={2}
                      dot={false}
                      name="Actual Sales"
                    />
                    <Line
                      type="monotone"
                      dataKey="predicted"
                      stroke="#14b8a6"
                      strokeWidth={2.5}
                      dot={{ r: 2.5, fill: "#14b8a6" }}
                      name="Predicted Demand"
                    />
                    {!isFallbackSku && (
                      <Line
                        type="monotone"
                        dataKey="lower"
                        stroke="#3b82f6"
                        strokeDasharray="4 4"
                        dot={false}
                        name="Lower Bound (P10)"
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {firstExplanation?.summary && (
            <Card
              title="Key Factors Associated With This Forecast"
              subtitle="Model associations (historical trends, recent demand, weekly patterns)"
            >
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                {firstExplanation.summary.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
