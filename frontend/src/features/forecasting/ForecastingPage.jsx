import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calendar, Sparkles } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../../services/api";
import { Badge, Card, EmptyState, ErrorBanner, LoadingSpinner } from "../../components/ui/Primitives";
import { formatNumber, formatPct } from "../../utils/formatters";

const TOOLTIP_STYLE = {
  backgroundColor: "#0c1425",
  border: "1px solid #1e293b",
  borderRadius: "12px",
  color: "#f1f5f9",
  fontSize: "12px",
};

export function ForecastingPage() {
  const qc = useQueryClient();
  const [trainHorizon, setTrainHorizon] = useState(30);
  const [viewDays, setViewDays] = useState(7);
  const [categoryId, setCategoryId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const { data: catData } = useQuery({ queryKey: ["categories"], queryFn: api.getCategories });
  const { data: prodData } = useQuery({
    queryKey: ["products", categoryId],
    queryFn: () => api.getProducts(categoryId ? { category_id: categoryId } : {}),
  });
  const { data: runData, isLoading: runLoading } = useQuery({
    queryKey: ["latest-forecast"],
    queryFn: api.getLatestForecastRun,
  });

  const categories = catData?.categories || [];
  const products = prodData?.products || [];
  const activeId =
    products.some((p) => String(p.id) === String(selectedProductId))
      ? selectedProductId
      : products[0]?.id || "";

  const { data: skuForecast, isLoading: skuLoading } = useQuery({
    queryKey: ["product-forecast", activeId],
    queryFn: () => api.getProductForecast(activeId),
    enabled: Boolean(activeId),
  });

  const trainMut = useMutation({
    mutationFn: (h) => api.trainForecasts(h),
    onSuccess: (res) => {
      setErrorMsg("");
      const r = res?.run;
      setSuccessMsg(
        r
          ? `Forecast run #${r.id} generated (${r.horizon_days}-day horizon, ${r.algorithm}, wMAPE ${formatPct(r.metrics?.wmape)}).`
          : "Forecast run generated successfully."
      );
      qc.invalidateQueries();
    },
    onError: (e) => {
      setSuccessMsg("");
      setErrorMsg(e.message);
    },
  });

  const run = runData?.run;
  const metrics = run?.metrics;
  const allForecasts = skuForecast?.forecasts || [];
  const visibleForecasts = allForecasts.slice(0, viewDays);
  const isFallbackSku = Boolean(visibleForecasts[0]?.explanation?.is_fallback);
  const totalExpectedDemand = visibleForecasts.reduce((sum, f) => sum + Number(f.predicted_qty || 0), 0);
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

  const handleViewSwitch = (days) => {
    setViewDays(days);
    if (run && run.horizon_days < days && !trainMut.isPending) {
      setTrainHorizon(days);
      trainMut.mutate(days);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">AI Demand Forecasting</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Global pooled HistGradientBoostingRegressor with chronological holdout validation &amp; sparse-history fallback
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl bg-[#111c33] border border-slate-700 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => handleViewSwitch(7)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                viewDays === 7 ? "bg-teal-500/20 text-teal-300" : "text-slate-400 hover:text-white"
              }`}
            >
              7-Day View
            </button>
            <button
              type="button"
              onClick={() => handleViewSwitch(30)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                viewDays === 30 ? "bg-teal-500/20 text-teal-300" : "text-slate-400 hover:text-white"
              }`}
            >
              30-Day View
            </button>
          </div>

          <select
            value={trainHorizon}
            onChange={(e) => setTrainHorizon(Number(e.target.value))}
            className="px-3 py-2 text-xs bg-[#111c33] border border-slate-700 rounded-xl text-slate-100"
          >
            <option value={7}>Train 7-Day</option>
            <option value={14}>Train 14-Day</option>
            <option value={30}>Train 30-Day</option>
          </select>
          <button
            type="button"
            onClick={() => trainMut.mutate(trainHorizon)}
            disabled={trainMut.isPending || products.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-500 disabled:opacity-40 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {trainMut.isPending ? "Training Model..." : "Train & Forecast"}
          </button>
        </div>
      </div>

      <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg("")} />
      {successMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-teal-500/10 border border-teal-500/30 text-teal-300 text-xs">
          {successMsg}
        </div>
      )}

      {run && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#0c1425] border border-slate-800 text-xs text-slate-300">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-400" />
            <span>
              Historical Data Period: <strong className="text-white">{run.train_start_date}</strong> to{" "}
              <strong className="text-white">{run.train_end_date}</strong>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span>Generated: <strong className="text-white">{run.created_at}</strong></span>
            <Badge variant={run.is_demo ? "DEMO" : "LIVE"}>
              {run.is_demo ? "SYNTHETIC DEMO DATA" : "LIVE DATA"}
            </Badge>
          </div>
        </div>
      )}

      {metrics && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Card>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Algorithm</p>
              <p className="text-sm font-bold text-white mt-1 truncate">{run.algorithm}</p>
            </Card>
            <Card>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Model MAE / RMSE</p>
              <p className="text-lg font-bold text-white mt-1">{metrics.mae} / {metrics.rmse}</p>
            </Card>
            <Card>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">7d MA Baseline MAE</p>
              <p className="text-lg font-bold text-slate-300 mt-1">{metrics.baseline_mae}</p>
            </Card>
            <Card>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Weighted MAPE</p>
              <p className="text-lg font-bold text-white mt-1">{formatPct(metrics.wmape)}</p>
            </Card>
            <Card>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">vs. Baseline</p>
              <p className={`text-lg font-bold mt-1 ${metrics.model_beat_baseline ? "text-teal-400" : "text-amber-400"}`}>
                {metrics.mae_improvement_pct >= 0 ? `+${metrics.mae_improvement_pct}%` : `${metrics.mae_improvement_pct}%`}
              </p>
            </Card>
          </div>
          {metrics.evaluation_note && (
            <p className="text-[11px] text-slate-400 px-1">{metrics.evaluation_note}</p>
          )}
        </div>
      )}

      {runLoading ? (
        <LoadingSpinner label="Checking forecast runs..." />
      ) : !run ? (
        <EmptyState
          title="No Forecast Run Available"
          description={
            products.length === 0
              ? "Load demo data or import products and sales history first before generating AI demand forecasts."
              : "No forecast run has been saved in the database yet. Click below to train the Scikit-learn model on your sales history and generate 7-day and 30-day predictions."
          }
          action={
            products.length > 0 && (
              <button
                type="button"
                onClick={() => trainMut.mutate(trainHorizon)}
                disabled={trainMut.isPending}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-teal-500 to-blue-600 text-white hover:from-teal-400 hover:to-blue-500 disabled:opacity-50 shadow-lg shadow-teal-500/20"
              >
                <Sparkles className="w-4 h-4" />
                {trainMut.isPending ? "Generating Forecasts..." : `Run ${trainHorizon}-Day Forecast`}
              </button>
            )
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

          <Card
            title="Historical Sales vs. Predicted Demand"
            subtitle={
              visibleForecasts.length
                ? `Total Expected Demand (${visibleForecasts.length}d): ${formatNumber(totalExpectedDemand, 1)} units (${formatNumber(totalExpectedDemand / visibleForecasts.length, 1)}/day avg)`
                : "Select a product"
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#111c33] border border-slate-700 rounded-xl text-slate-100"
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  value={activeId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#111c33] border border-slate-700 rounded-xl text-slate-100"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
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
                    {!isFallbackSku && (
                      <Area type="monotone" dataKey="upper" stroke="none" fill="#14b8a6" fillOpacity={0.14} name="Upper Bound (P90)" />
                    )}
                    <Line type="monotone" dataKey="actual" stroke="#94a3b8" strokeWidth={2} dot={false} name="Actual Sales" />
                    <Line type="monotone" dataKey="predicted" stroke="#14b8a6" strokeWidth={2.5} dot={{ r: 2.5, fill: "#14b8a6" }} name="Predicted Demand" />
                    {!isFallbackSku && (
                      <Line type="monotone" dataKey="lower" stroke="#3b82f6" strokeDasharray="4 4" dot={false} name="Lower Bound (P10)" />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {firstExplanation?.summary && (
            <Card title="Key Factors Associated With This Forecast" subtitle="Model associations (historical trends, recent demand, weekly patterns)">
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
