import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpDown, Flame, ShieldAlert, ShieldCheck, Sliders } from "lucide-react";
import { api } from "../../services/api";
import { Badge, Card, EmptyState, ErrorBanner, KpiCard, LoadingSpinner, ModalDialog } from "../../components/ui/Primitives";

const RISK_ORDER = { CRITICAL: 1, HIGH: 2, MEDIUM: 3, LOW: 4 };

export function StockoutRiskPage() {
  const qc = useQueryClient();
  const [riskFilter, setRiskFilter] = useState("");
  const [spoilageOnly, setSpoilageOnly] = useState(false);
  const [sortBy, setSortBy] = useState("stockout_risk");
  const [sortDir, setSortDir] = useState("asc");
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [movementType, setMovementType] = useState("RESTOCK");
  const [qtyDelta, setQtyDelta] = useState("10");
  const [notes, setNotes] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["recommendations-risk"],
    queryFn: () => api.getRecommendations(),
  });

  const adjustMut = useMutation({
    mutationFn: api.adjustInventory,
    onSuccess: () => {
      setAdjustTarget(null);
      setErrorMsg("");
      qc.invalidateQueries();
    },
    onError: (e) => setErrorMsg(e.message),
  });

  const allRecs = data?.recommendations || [];
  const isDemo = allRecs[0]?.is_demo === 1;
  const counts = {
    CRITICAL: allRecs.filter((r) => r.stockout_risk === "CRITICAL").length,
    HIGH: allRecs.filter((r) => r.stockout_risk === "HIGH").length,
    SPOILAGE_HIGH: allRecs.filter((r) => r.spoilage_risk === "HIGH").length,
    LOW: allRecs.filter((r) => r.stockout_risk === "LOW").length,
  };

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  const filteredAndSorted = useMemo(() => {
    const filtered = allRecs.filter((r) => {
      if (riskFilter && r.stockout_risk !== riskFilter) return false;
      if (spoilageOnly && r.spoilage_risk !== "HIGH") return false;
      return true;
    });
    const mult = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === "product_name") return a.product_name.localeCompare(b.product_name) * mult;
      if (sortBy === "current_stock") return (a.current_stock - b.current_stock) * mult;
      if (sortBy === "days_of_cover") return (a.days_of_cover - b.days_of_cover) * mult;
      if (sortBy === "spoilage_risk") return ((RISK_ORDER[a.spoilage_risk] || 9) - (RISK_ORDER[b.spoilage_risk] || 9)) * mult;
      return ((RISK_ORDER[a.stockout_risk] || 9) - (RISK_ORDER[b.stockout_risk] || 9)) * mult;
    });
  }, [allRecs, riskFilter, spoilageOnly, sortBy, sortDir]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-white tracking-tight">Stockout &amp; Spoilage Risk Matrix</h1>
            {allRecs.length > 0 && (
              <Badge variant={isDemo ? "DEMO" : "LIVE"}>{isDemo ? "SYNTHETIC DEMO DATA" : "LIVE DATA"}</Badge>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Compare Days of Cover against Supplier Lead Time, Safety Stock, and Perishable Shelf-Life limits
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={spoilageOnly} onChange={(e) => setSpoilageOnly(e.target.checked)} />
            <span>High Spoilage Risk Only</span>
          </label>
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-[#111c33] border border-slate-700 rounded-xl text-slate-100"
          >
            <option value="">All Stockout Tiers</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </div>
      </div>

      {error && <ErrorBanner message={error.message} />}

      {isLoading ? (
        <LoadingSpinner label="Analyzing SKU risk tiers..." />
      ) : allRecs.length === 0 ? (
        <EmptyState
          title="No Risk Analysis Available"
          description="Train the AI forecasting model first to evaluate SKU-level stockout and spoilage risks."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Critical Stockout" value={counts.CRITICAL} hint="Cover < Lead Time" icon={ShieldAlert} tone="danger" />
            <KpiCard label="High Risk" value={counts.HIGH} hint="At or below Reorder Point" icon={AlertTriangle} tone="warning" />
            <KpiCard label="High Spoilage Risk" value={counts.SPOILAGE_HIGH} hint="Stock > Shelf-life demand" icon={Flame} tone="warning" />
            <KpiCard label="Healthy Stock" value={counts.LOW} hint="Adequate buffer above ROP" icon={ShieldCheck} tone="success" />
          </div>

          <Card title="Sortable SKU Risk Matrix" subtitle="Click column headers to sort; explanations reflect actual stock, lead time, and forecasts">
            <div tabIndex={0} role="region" aria-label="Stockout risk table" className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#111c33] text-slate-300 border-y border-slate-800 z-10">
                  <tr>
                    <th className="py-3 px-3 font-semibold">
                      <button type="button" onClick={() => toggleSort("product_name")} className="inline-flex items-center gap-1 hover:text-white">
                        SKU / Product <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3 font-semibold text-right">
                      <button type="button" onClick={() => toggleSort("current_stock")} className="inline-flex items-center gap-1 hover:text-white">
                        On Hand <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3 font-semibold">
                      <button type="button" onClick={() => toggleSort("days_of_cover")} className="inline-flex items-center gap-1 hover:text-white">
                        Days of Cover <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3 font-semibold">
                      <button type="button" onClick={() => toggleSort("stockout_risk")} className="inline-flex items-center gap-1 hover:text-white">
                        Stockout Risk <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3 font-semibold">
                      <button type="button" onClick={() => toggleSort("spoilage_risk")} className="inline-flex items-center gap-1 hover:text-white">
                        Spoilage <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3 font-semibold">Risk Reason</th>
                    <th className="py-3 px-3 font-semibold text-right">Adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredAndSorted.map((r) => {
                    const ratio = Math.min(100, Math.round((r.days_of_cover / Math.max(r.lead_time_days * 3, 1)) * 100));
                    const barColor =
                      r.stockout_risk === "CRITICAL"
                        ? "bg-rose-500"
                        : r.stockout_risk === "HIGH"
                          ? "bg-amber-500"
                          : r.stockout_risk === "MEDIUM"
                            ? "bg-blue-500"
                            : "bg-teal-500";
                    return (
                      <tr key={r.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-3">
                          <p className="font-semibold text-white">{r.product_name}</p>
                          <p className="text-[11px] text-slate-400">{r.sku} • Lead {r.lead_time_days}d / Shelf {r.shelf_life_days}d</p>
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-white">{r.current_stock}</td>
                        <td className="py-3 px-3 min-w-[140px]">
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <span className="text-slate-200 font-medium">{r.days_of_cover} days</span>
                            <span className="text-slate-500">ROP {r.reorder_point}</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div className={`h-full ${barColor}`} style={{ width: `${ratio}%` }} />
                          </div>
                        </td>
                        <td className="py-3 px-3"><Badge variant={r.stockout_risk}>{r.stockout_risk}</Badge></td>
                        <td className="py-3 px-3"><Badge variant={r.spoilage_risk}>{r.spoilage_risk}</Badge></td>
                        <td className="py-3 px-3 text-slate-300 max-w-xs">{r.risk_reason}</td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg("");
                              setAdjustTarget(r);
                              setMovementType("RESTOCK");
                              setQtyDelta(String(Math.max(1, r.suggested_order_qty || 10)));
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111c33] border border-slate-700 text-slate-200 hover:bg-slate-800 text-[11px]"
                          >
                            <Sliders className="w-3 h-3 text-teal-400" /> Adjust
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <ModalDialog
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={adjustTarget ? `Adjust Stock: ${adjustTarget.product_name}` : "Adjust Stock"}
      >
        <div className="space-y-4 text-xs">
          <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg("")} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Movement Type</label>
              <select
                value={movementType}
                onChange={(e) => setMovementType(e.target.value)}
                className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2.5 text-white"
              >
                <option value="RESTOCK">RESTOCK (+)</option>
                <option value="ADJUSTMENT">ADJUSTMENT (+/-)</option>
                <option value="SPOILAGE">SPOILAGE (-)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Quantity Delta</label>
              <input
                type="number"
                value={qtyDelta}
                onChange={(e) => setQtyDelta(e.target.value)}
                className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2.5 text-white"
              />
            </div>
          </div>
          <input
            placeholder="Reason / notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2.5 text-white"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdjustTarget(null)}
              className="px-3.5 py-2 rounded-xl border border-slate-700 text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                adjustMut.mutate({
                  product_id: adjustTarget.product_id,
                  movement_type: movementType,
                  quantity_delta: movementType === "SPOILAGE" ? -Math.abs(Number(qtyDelta)) : Number(qtyDelta),
                  notes,
                })
              }
              disabled={adjustMut.isPending}
              className="px-4 py-2 rounded-xl font-semibold bg-gradient-to-r from-teal-500 to-blue-600 text-white"
            >
              {adjustMut.isPending ? "Saving..." : "Apply Adjustment"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
