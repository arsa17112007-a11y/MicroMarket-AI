import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShoppingCart, Trash2, Upload } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../../services/api";
import { Badge, Card, ErrorBanner, LoadingSpinner, ModalDialog } from "../../components/ui/Primitives";
import { formatCurrency } from "../../utils/formatters";

const TOOLTIP_STYLE = {
  backgroundColor: "#0c1425",
  border: "1px solid #1e293b",
  borderRadius: "12px",
  color: "#f1f5f9",
  fontSize: "12px",
};

export function SalesPage() {
  const qc = useQueryClient();
  const [saleDate, setSaleDate] = useState(new Date().toISOString().slice(0, 10));
  const [basket, setBasket] = useState([{ product_id: "", quantity_sold: "1", promo_active: false, discount_pct: "10" }]);
  const [feedback, setFeedback] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [importError, setImportError] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState(
    "sku,sale_date,quantity_sold,unit_price,promo_active,discount_pct\nREAL-001,2026-12-15,12,3.99,0,0"
  );
  const [replaceDemo, setReplaceDemo] = useState(false);

  const { data: prodData } = useQuery({ queryKey: ["products"], queryFn: () => api.getProducts() });
  const { data: salesData, isLoading } = useQuery({ queryKey: ["sales"], queryFn: () => api.getSales({ limit: 50 }) });
  const { data: summaryData } = useQuery({ queryKey: ["sales-summary"], queryFn: () => api.getDailySalesSummary(30) });

  const products = prodData?.products || [];

  const saleMut = useMutation({
    mutationFn: api.createSale,
    onSuccess: (res) => {
      setErrorMsg("");
      const created = res.sales || [res.sale];
      const total = created.reduce((acc, s) => acc + Number(s.revenue || 0), 0);
      setFeedback(`Recorded ${created.length} line item(s) totaling ${formatCurrency(total)}.`);
      setBasket([{ product_id: products[0]?.id ? String(products[0].id) : "", quantity_sold: "1", promo_active: false, discount_pct: "10" }]);
      qc.invalidateQueries();
    },
    onError: (e) => {
      setFeedback("");
      setErrorMsg(e.message);
    },
  });

  const importMut = useMutation({
    mutationFn: ({ csv, replace }) => api.importSalesCsv(csv, replace),
    onSuccess: (res) => {
      setShowImport(false);
      setImportError("");
      setFeedback(`Imported ${res.imported} live sales records.`);
      qc.invalidateQueries();
    },
    onError: (e) => setImportError(e.message),
  });

  const resolvedBasket = basket.map((item) => ({
    ...item,
    product_id: item.product_id || (products[0]?.id ? String(products[0].id) : ""),
  }));

  const estimatedTotal = resolvedBasket.reduce((sum, item) => {
    const prod = products.find((p) => String(p.id) === String(item.product_id));
    if (!prod) return sum;
    const disc = item.promo_active ? Number(item.discount_pct || 0) : 0;
    const price = prod.selling_price * (1 - disc / 100);
    return sum + price * Number(item.quantity_sold || 0);
  }, 0);

  const handleRecordSale = (e) => {
    e.preventDefault();
    if (!products.length) return;
    const items = resolvedBasket.map((item) => ({
      product_id: Number(item.product_id),
      quantity_sold: Number(item.quantity_sold),
      promo_active: item.promo_active,
      discount_pct: item.promo_active ? Number(item.discount_pct) : 0,
    }));
    saleMut.mutate({ sale_date: saleDate, items });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Sales Management</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Log single or multi-product sales (atomic stock deduction), import POS CSVs, and monitor 30-day revenue
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setImportError(""); setShowImport(true); }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#111c33] border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors"
        >
          <Upload className="w-3.5 h-3.5 text-teal-400" /> Import Sales CSV
        </button>
      </div>

      <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg("")} />
      {feedback && (
        <div className="px-4 py-2.5 rounded-xl bg-teal-500/10 border border-teal-500/30 text-teal-300 text-xs">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card title="Record Sale Transaction" subtitle="Supports multi-item basket & atomic stock deduction">
          <form onSubmit={handleRecordSale} className="space-y-3.5 text-xs">
            <div>
              <label className="block font-medium text-slate-300 mb-1">Transaction Date</label>
              <input
                type="date"
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-2 text-slate-100"
              />
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {resolvedBasket.map((item, idx) => (
                <div key={idx} className="p-2.5 rounded-xl bg-[#111c33] border border-slate-800 space-y-2">
                  <div className="flex items-center gap-2">
                    <select
                      value={item.product_id}
                      onChange={(e) => {
                        const next = [...resolvedBasket];
                        next[idx].product_id = e.target.value;
                        setBasket(next);
                      }}
                      className="flex-1 bg-[#0c1425] border border-slate-700 rounded-lg p-1.5 text-slate-100"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Stock: {p.current_stock})
                        </option>
                      ))}
                    </select>
                    {resolvedBasket.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setBasket(resolvedBasket.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="number"
                      min="1"
                      value={item.quantity_sold}
                      onChange={(e) => {
                        const next = [...resolvedBasket];
                        next[idx].quantity_sold = e.target.value;
                        setBasket(next);
                      }}
                      className="w-20 bg-[#0c1425] border border-slate-700 rounded-lg p-1.5 text-slate-100"
                    />
                    <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.promo_active}
                        onChange={(e) => {
                          const next = [...resolvedBasket];
                          next[idx].promo_active = e.target.checked;
                          setBasket(next);
                        }}
                      />
                      <span>Promo</span>
                    </label>
                    {item.promo_active && (
                      <input
                        type="number"
                        min="0"
                        max="90"
                        value={item.discount_pct}
                        onChange={(e) => {
                          const next = [...resolvedBasket];
                          next[idx].discount_pct = e.target.value;
                          setBasket(next);
                        }}
                        className="w-16 bg-[#0c1425] border border-slate-700 rounded-lg p-1.5 text-slate-100"
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setBasket([...resolvedBasket, { product_id: products[0]?.id ? String(products[0].id) : "", quantity_sold: "1", promo_active: false, discount_pct: "10" }])
              }
              className="w-full inline-flex items-center justify-center gap-1 py-1.5 rounded-xl border border-dashed border-slate-700 text-slate-300 hover:bg-slate-800/60"
            >
              <Plus className="w-3.5 h-3.5 text-teal-400" /> Add Another Product
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <span className="text-slate-400">Estimated Total</span>
              <span className="text-sm font-bold text-teal-400">{formatCurrency(estimatedTotal)}</span>
            </div>

            <button
              type="submit"
              disabled={saleMut.isPending || products.length === 0}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-500 disabled:opacity-50 transition-colors"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              {saleMut.isPending ? "Recording..." : "Complete Sale"}
            </button>
          </form>
        </Card>

        <Card title="30-Day Store Revenue Trend" subtitle="Aggregated daily sales" className="lg:col-span-2">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summaryData?.daily_summary || []}>
                <defs>
                  <linearGradient id="blueGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="sale_date" tick={{ fontSize: 10, fill: "#94a3b8" }} stroke="#334155" />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} stroke="#334155" />
                <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => formatCurrency(v)} />
                <Area type="monotone" dataKey="total_revenue" stroke="#3b82f6" fill="url(#blueGrad)" strokeWidth={2.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Recent Sales Transactions" subtitle="Latest 50 records">
        {isLoading ? (
          <LoadingSpinner label="Loading sales ledger..." />
        ) : (
          <div tabIndex={0} role="region" aria-label="Sales transactions table" className="overflow-x-auto max-h-[460px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-[#111c33] text-slate-300 border-y border-slate-800 z-10">
                <tr>
                  <th className="py-3 px-3 font-semibold">Date</th>
                  <th className="py-3 px-3 font-semibold">Product</th>
                  <th className="py-3 px-3 font-semibold text-right">Qty</th>
                  <th className="py-3 px-3 font-semibold text-right">Unit Price</th>
                  <th className="py-3 px-3 font-semibold text-right">Total Amount</th>
                  <th className="py-3 px-3 font-semibold">Promo</th>
                  <th className="py-3 px-3 font-semibold">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(salesData?.sales || []).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-3 text-slate-400">{s.sale_date}</td>
                    <td className="py-2.5 px-3 font-medium text-white">{s.product_name}</td>
                    <td className="py-2.5 px-3 text-right text-slate-200">{s.quantity_sold}</td>
                    <td className="py-2.5 px-3 text-right text-slate-300">{formatCurrency(s.unit_price)}</td>
                    <td className="py-2.5 px-3 text-right font-semibold text-teal-400">{formatCurrency(s.revenue)}</td>
                    <td className="py-2.5 px-3">
                      {s.promo_active ? <Badge variant="MEDIUM">{s.discount_pct}% OFF</Badge> : <span className="text-slate-500">—</span>}
                    </td>
                    <td className="py-2.5 px-3"><Badge variant={s.is_demo ? "DEMO" : "LIVE"}>{s.is_demo ? "DEMO" : "LIVE"}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ModalDialog open={showImport} onClose={() => setShowImport(false)} title="Import Real Sales History (CSV)">
        <div className="space-y-4">
          <p className="text-xs text-slate-400">
            Requires live SKUs already present in Products. Check below to replace synthetic demo data if demo mode is active.
          </p>
          <ErrorBanner message={importError} onDismiss={() => setImportError("")} />
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-3 text-xs font-mono text-slate-100"
          />
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={replaceDemo} onChange={(e) => setReplaceDemo(e.target.checked)} />
            <span>Clear synthetic demo data before importing live sales</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="px-3.5 py-2 text-xs rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => importMut.mutate({ csv: csvText, replace: replaceDemo })}
              disabled={importMut.isPending}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-teal-500 to-blue-600 text-white"
            >
              {importMut.isPending ? "Importing..." : "Import Sales"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
