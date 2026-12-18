import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Info, Play, RotateCcw } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../../services/api";
import { Badge, Card, EmptyState, ErrorBanner, LoadingSpinner } from "../../components/ui/Primitives";
import { formatCurrency } from "../../utils/formatters";

const TOOLTIP_STYLE = {
  backgroundColor: "#0c1425",
  border: "1px solid #1e293b",
  borderRadius: "12px",
  color: "#f1f5f9",
  fontSize: "12px",
};

export function SimulatorPage() {
  const { data: prodData } = useQuery({ queryKey: ["products"], queryFn: () => api.getProducts() });
  const { data: runData, isLoading: runLoading } = useQuery({
    queryKey: ["latest-forecast"],
    queryFn: api.getLatestForecastRun,
  });
  const products = prodData?.products || [];

  const [productId, setProductId] = useState("");
  const [horizonDays, setHorizonDays] = useState(14);
  const [priceChangePct, setPriceChangePct] = useState(0);
  const [promoActive, setPromoActive] = useState(false);
  const [discountPct, setDiscountPct] = useState(15);
  const [demandShockPct, setDemandShockPct] = useState(0);
  const [leadTimeOverride, setLeadTimeOverride] = useState("");
  const [stockOverride, setStockOverride] = useState("");

  const activeId = productId || products[0]?.id || "";
  const selectedProduct = products.find((p) => String(p.id) === String(activeId));

  const simMut = useMutation({
    mutationFn: api.runSimulation,
  });

  const buildPayload = (overrides = {}) => ({
    product_id: Number(activeId),
    horizon_days: overrides.horizonDays ?? horizonDays,
    price_change_pct: overrides.priceChangePct ?? priceChangePct,
    promo_active: overrides.promoActive ?? promoActive,
    discount_pct: (overrides.promoActive ?? promoActive) ? (overrides.discountPct ?? discountPct) : 0,
    demand_shock_pct: overrides.demandShockPct ?? demandShockPct,
    ...((overrides.leadTimeOverride ?? leadTimeOverride) !== ""
      ? { lead_time_days: Number(overrides.leadTimeOverride ?? leadTimeOverride) }
      : {}),
    ...((overrides.stockOverride ?? stockOverride) !== ""
      ? { starting_stock: Number(overrides.stockOverride ?? stockOverride) }
      : {}),
  });

  useEffect(() => {
    if (activeId && runData?.run) {
      simMut.mutate(buildPayload());
    }
  }, [activeId, runData?.run?.id]);

  const handleRun = () => {
    if (!activeId) return;
    simMut.mutate(buildPayload());
  };

  const handleReset = () => {
    setHorizonDays(14);
    setPriceChangePct(0);
    setPromoActive(false);
    setDiscountPct(15);
    setDemandShockPct(0);
    setLeadTimeOverride("");
    setStockOverride("");
    if (activeId) {
      simMut.mutate(
        buildPayload({
          horizonDays: 14,
          priceChangePct: 0,
          promoActive: false,
          discountPct: 0,
          demandShockPct: 0,
          leadTimeOverride: "",
          stockOverride: "",
        })
      );
    }
  };

  if (runLoading) {
    return <LoadingSpinner label="Loading simulator..." />;
  }

  if (!runData?.run) {
    return (
      <EmptyState
        title="Train AI Model First"
        description="The What-If Simulator uses the trained Scikit-learn demand model. Click 'Train & Refresh AI' in the top bar first."
      />
    );
  }

  const res = simMut.data;
  const base = res?.baseline_summary;
  const sim = res?.simulated_summary;
  const deltas = res?.deltas;
  const hist = res?.historical_summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-white tracking-tight">What-If Scenario Simulator</h1>
            {res && (
              <Badge variant={res.is_assumption_based ? "HIGH" : "LOW"}>
                {res.is_assumption_based ? "Assumption-Based Estimate" : "Historical Price-Response Model"}
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Test hypothetical pricing &amp; promotion scenarios without changing store prices, stock, or saved forecasts
          </p>
        </div>
        {selectedProduct && (
          <Badge variant={selectedProduct.is_demo ? "DEMO" : "LIVE"}>
            {selectedProduct.is_demo ? "SYNTHETIC DEMO DATA" : "LIVE DATA"}
          </Badge>
        )}
      </div>

      {simMut.error && <ErrorBanner message={simMut.error.message} />}

      {selectedProduct && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <Card>
            <p className="text-slate-400">Current Selling Price</p>
            <p className="text-base font-bold text-white mt-0.5">{formatCurrency(selectedProduct.selling_price)}</p>
          </Card>
          <Card>
            <p className="text-slate-400">Simulated Effective Price</p>
            <p className="text-base font-bold text-teal-400 mt-0.5">
              {res ? formatCurrency(res.parameters.effective_sim_price) : formatCurrency(selectedProduct.selling_price)}
            </p>
          </Card>
          <Card>
            <p className="text-slate-400">Historical Avg Sales</p>
            <p className="text-base font-bold text-white mt-0.5">
              {hist ? `${hist.avg_daily_sales} /day (${hist.recorded_days}d)` : "—"}
            </p>
          </Card>
          <Card>
            <p className="text-slate-400">Current Stock on Hand</p>
            <p className="text-base font-bold text-white mt-0.5">{selectedProduct.current_stock} units</p>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card
          title="Scenario Controls"
          subtitle="Adjust levers & run non-destructive inference"
          action={
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#111c33] border border-slate-700 text-slate-300 hover:text-white"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          }
        >
          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-medium text-slate-300 mb-1.5">Target SKU</label>
              <select
                value={activeId}
                onChange={(e) => setProductId(e.target.value)}
                className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2.5 text-slate-100"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-300">Hypothetical Price Change</span>
                <span className="font-semibold text-teal-400">{priceChangePct > 0 ? `+${priceChangePct}%` : `${priceChangePct}%`}</span>
              </div>
              <input
                type="range"
                min="-30"
                max="30"
                step="5"
                value={priceChangePct}
                onChange={(e) => setPriceChangePct(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-300">External Demand Shock</span>
                <span className="font-semibold text-blue-400">{demandShockPct > 0 ? `+${demandShockPct}%` : `${demandShockPct}%`}</span>
              </div>
              <input
                type="range"
                min="-40"
                max="60"
                step="5"
                value={demandShockPct}
                onChange={(e) => setDemandShockPct(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-400 mb-1">Lead Time Override</label>
                <input
                  type="number"
                  min="1"
                  placeholder="Default"
                  value={leadTimeOverride}
                  onChange={(e) => setLeadTimeOverride(e.target.value)}
                  className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2 text-white"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-400 mb-1">Starting Stock</label>
                <input
                  type="number"
                  min="0"
                  placeholder="Current"
                  value={stockOverride}
                  onChange={(e) => setStockOverride(e.target.value)}
                  className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2 text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 font-medium text-slate-300 cursor-pointer">
                <input type="checkbox" checked={promoActive} onChange={(e) => setPromoActive(e.target.checked)} />
                <span>Run Promotion</span>
              </label>
              {promoActive && (
                <select
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Number(e.target.value))}
                  className="bg-[#111c33] border border-slate-700 rounded-xl p-1.5 text-slate-100"
                >
                  <option value={10}>10% OFF</option>
                  <option value={15}>15% OFF</option>
                  <option value={20}>20% OFF</option>
                  <option value={25}>25% OFF</option>
                </select>
              )}
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1.5">Horizon</label>
              <select
                value={horizonDays}
                onChange={(e) => setHorizonDays(Number(e.target.value))}
                className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2.5 text-slate-100"
              >
                <option value={7}>7 Days</option>
                <option value={14}>14 Days</option>
                <option value={30}>30 Days</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleRun}
              disabled={simMut.isPending}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-500 disabled:opacity-50 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              {simMut.isPending ? "Simulating..." : "Run What-If Simulation"}
            </button>
          </div>
        </Card>

        <div className="lg:col-span-2 space-y-6">
          {base && sim && deltas && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <Card>
                <p className="text-slate-400">Estimated Units</p>
                <p className="text-base font-bold text-white mt-1">
                  {sim.total_units}{" "}
                  <span className={deltas.units_change_pct >= 0 ? "text-teal-400 text-xs" : "text-rose-400 text-xs"}>
                    ({deltas.units_change_pct >= 0 ? `+${deltas.units_change_pct}%` : `${deltas.units_change_pct}%`})
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">Base: {base.total_units}</p>
              </Card>
              <Card>
                <p className="text-slate-400">Estimated Revenue</p>
                <p className="text-base font-bold text-teal-400 mt-1">
                  {formatCurrency(sim.projected_revenue)}{" "}
                  <span className="text-xs">
                    ({deltas.revenue_change_pct >= 0 ? `+${deltas.revenue_change_pct}%` : `${deltas.revenue_change_pct}%`})
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">Base: {formatCurrency(base.projected_revenue)}</p>
              </Card>
              <Card>
                <p className="text-slate-400">Gross Profit</p>
                <p className="text-base font-bold text-white mt-1">
                  {formatCurrency(sim.projected_profit)}{" "}
                  <span className={deltas.profit_change_pct >= 0 ? "text-teal-400 text-xs" : "text-rose-400 text-xs"}>
                    ({deltas.profit_change_pct >= 0 ? `+${deltas.profit_change_pct}%` : `${deltas.profit_change_pct}%`})
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">Base: {formatCurrency(base.projected_profit)}</p>
              </Card>
              <Card>
                <p className="text-slate-400">Simulated Risk</p>
                <div className="mt-1.5"><Badge variant={sim.stockout_risk}>{sim.stockout_risk}</Badge></div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {sim.stockout_day ? `Stockout Day ${sim.stockout_day}` : "No stockout"}
                </p>
              </Card>
            </div>
          )}

          <Card title="Baseline vs. Simulated Daily Demand" subtitle="Projected units sold per day">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={res?.daily_comparison || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#94a3b8" }} stroke="#334155" />
                  <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} stroke="#334155" />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend />
                  <Line type="monotone" dataKey="baseline_qty" stroke="#64748b" strokeDasharray="4 4" strokeWidth={2} name="Baseline Demand" />
                  <Line type="monotone" dataKey="simulated_qty" stroke="#14b8a6" strokeWidth={2.5} name="Simulated Demand" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card title="Projected Stock-On-Hand Depletion" subtitle="Remaining inventory trajectory under baseline vs. scenario">
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={res?.daily_comparison || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#94a3b8" }} stroke="#334155" />
                  <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} stroke="#334155" />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend />
                  <Line type="monotone" dataKey="baseline_stock" stroke="#64748b" strokeDasharray="4 4" strokeWidth={2} name="Baseline Stock" />
                  <Line type="monotone" dataKey="simulated_stock" stroke="#3b82f6" strokeWidth={2.5} name="Simulated Stock" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {res?.assumptions?.length > 0 && (
            <Card
              title="Simulation Assumptions & Limitations"
              subtitle="Transparency notice for decision support"
              action={<Info className="w-4 h-4 text-blue-400" />}
            >
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                {res.assumptions.map((a, idx) => (
                  <li key={idx}>{a}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
