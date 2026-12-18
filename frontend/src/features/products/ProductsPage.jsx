import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Edit2, Plus, Search, Trash2, Upload } from "lucide-react";
import { api } from "../../services/api";
import { Badge, Card, ErrorBanner, LoadingSpinner, ModalDialog } from "../../components/ui/Primitives";
import { formatCurrency, formatPct } from "../../utils/formatters";

const EMPTY_FORM = {
  sku: "",
  name: "",
  category_id: "",
  unit_cost: "",
  selling_price: "",
  current_stock: "20",
  lead_time_days: "2",
  shelf_life_days: "14",
  min_order_qty: "6",
  supplier_name: "",
};

const PAGE_SIZE = 10;

export function ProductsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [page, setPage] = useState(1);
  const [editingProduct, setEditingProduct] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showProductModal, setShowProductModal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState(
    "sku,name,category,unit_cost,selling_price,current_stock,lead_time_days,shelf_life_days\nREAL-001,Organic Oat Milk 1L,Dairy & Eggs,2.10,3.99,24,2,14"
  );
  const [replaceDemo, setReplaceDemo] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);

  const { data: catData } = useQuery({ queryKey: ["categories"], queryFn: api.getCategories });
  const { data: prodData, isLoading, error } = useQuery({
    queryKey: ["products", search, categoryId],
    queryFn: () =>
      api.getProducts({ ...(search ? { search } : {}), ...(categoryId ? { category_id: categoryId } : {}) }),
  });

  const saveMut = useMutation({
    mutationFn: (payload) =>
      editingProduct ? api.updateProduct(editingProduct.id, payload) : api.createProduct(payload),
    onSuccess: () => {
      setShowProductModal(false);
      setEditingProduct(null);
      setErrorMsg("");
      setSuccessMsg(editingProduct ? "Product updated successfully." : "Product created successfully.");
      qc.invalidateQueries();
    },
    onError: (e) => setErrorMsg(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id) => api.deleteProduct(id),
    onSuccess: () => {
      setDeleteTarget(null);
      setErrorMsg("");
      setSuccessMsg("Product archived safely (historical sales records preserved).");
      qc.invalidateQueries();
    },
    onError: (e) => setErrorMsg(e.message),
  });

  const importMut = useMutation({
    mutationFn: ({ csv, replace }) => api.importProductsCsv(csv, replace),
    onSuccess: (res) => {
      setShowImport(false);
      setErrorMsg("");
      setSuccessMsg(`Imported ${res.imported} live products (mode: ${res.data_mode}).`);
      qc.invalidateQueries();
    },
    onError: (e) => setErrorMsg(e.message),
  });

  const categories = catData?.categories || [];
  const products = prodData?.products || [];
  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = products.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openAdd = () => {
    setEditingProduct(null);
    setErrorMsg("");
    setForm({ ...EMPTY_FORM, category_id: categories[0]?.id || "" });
    setShowProductModal(true);
  };

  const openEdit = (p) => {
    setEditingProduct(p);
    setErrorMsg("");
    setForm({
      sku: p.sku,
      name: p.name,
      category_id: String(p.category_id),
      unit_cost: String(p.unit_cost),
      selling_price: String(p.selling_price),
      current_stock: String(p.current_stock),
      lead_time_days: String(p.lead_time_days),
      shelf_life_days: String(p.shelf_life_days),
      min_order_qty: String(p.min_order_qty),
      supplier_name: p.supplier_name || "",
    });
    setShowProductModal(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Product Catalog</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Manage SKU pricing, unit costs, reorder thresholds, supplier lead times, and live CSV imports
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setErrorMsg(""); setShowImport(true); }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#111c33] border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-teal-400" /> Import CSV
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-500 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Add Product
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error.message} />}
      {successMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-teal-500/10 border border-teal-500/30 text-teal-300 text-xs">
          {successMsg}
        </div>
      )}

      <Card>
        <div className="flex flex-wrap gap-3 mb-4">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by SKU or product name..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#111c33] border border-slate-700/80 rounded-xl text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <select
            value={categoryId}
            onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}
            className="px-3 py-2 text-xs bg-[#111c33] border border-slate-700/80 rounded-xl text-slate-100"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <LoadingSpinner label="Loading product catalog..." />
        ) : (
          <>
            <div tabIndex={0} role="region" aria-label="Product catalog table" className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#111c33] text-slate-300 border-y border-slate-800 z-10">
                  <tr>
                    <th className="py-3 px-3 font-semibold">SKU</th>
                    <th className="py-3 px-3 font-semibold">Product</th>
                    <th className="py-3 px-3 font-semibold">Category</th>
                    <th className="py-3 px-3 font-semibold text-right">Cost</th>
                    <th className="py-3 px-3 font-semibold text-right">Price</th>
                    <th className="py-3 px-3 font-semibold text-right">Margin</th>
                    <th className="py-3 px-3 font-semibold text-right">Stock / Threshold</th>
                    <th className="py-3 px-3 font-semibold text-right">Lead / Shelf</th>
                    <th className="py-3 px-3 font-semibold">Source</th>
                    <th className="py-3 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {pagedProducts.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        No products found. Load demo data or import a CSV to get started.
                      </td>
                    </tr>
                  ) : (
                    pagedProducts.map((p) => {
                      const margin = p.selling_price > 0 ? ((p.selling_price - p.unit_cost) / p.selling_price) * 100 : 0;
                      const isLow = p.current_stock <= p.min_order_qty;
                      return (
                        <tr key={p.id} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-3 px-3 font-mono text-teal-300">{p.sku}</td>
                          <td className="py-3 px-3 font-medium text-white">{p.name}</td>
                          <td className="py-3 px-3 text-slate-400">{p.category_name}</td>
                          <td className="py-3 px-3 text-right text-slate-300">{formatCurrency(p.unit_cost)}</td>
                          <td className="py-3 px-3 text-right font-semibold text-white">{formatCurrency(p.selling_price)}</td>
                          <td className="py-3 px-3 text-right text-teal-400">{formatPct(margin)}</td>
                          <td className="py-3 px-3 text-right">
                            <span className={`font-semibold ${isLow ? "text-amber-400" : "text-white"}`}>{p.current_stock}</span>
                            <span className="text-slate-500"> / {p.min_order_qty}</span>
                          </td>
                          <td className="py-3 px-3 text-right text-slate-400">{p.lead_time_days}d / {p.shelf_life_days}d</td>
                          <td className="py-3 px-3">
                            <Badge variant={p.is_demo ? "DEMO" : "LIVE"}>{p.is_demo ? "DEMO" : "LIVE"}</Badge>
                          </td>
                          <td className="py-3 px-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEdit(p)}
                                aria-label={`Edit ${p.name}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => { setErrorMsg(""); setDeleteTarget(p); }}
                                aria-label={`Delete ${p.name}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {products.length > PAGE_SIZE && (
              <div className="flex items-center justify-between pt-4 mt-2 border-t border-slate-800/80 text-xs text-slate-400">
                <span>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, products.length)} of {products.length} products
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-800"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-slate-200">Page {safePage} / {totalPages}</span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-800"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <ModalDialog
        open={showProductModal}
        onClose={() => setShowProductModal(false)}
        title={editingProduct ? `Edit SKU: ${editingProduct.sku}` : "Add New Product"}
      >
        <div className="space-y-4">
          <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg("")} />
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">SKU *</label>
              <input
                autoFocus
                placeholder="e.g. DRY-009"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Category *</label>
              <select
                value={form.category_id}
                onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              >
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-slate-400 mb-1">Product Name *</label>
              <input
                placeholder="Product Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Unit Cost ($) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.unit_cost}
                onChange={(e) => setForm({ ...form, unit_cost: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Selling Price ($) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.selling_price}
                onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Current Stock *</label>
              <input
                type="number"
                min="0"
                value={form.current_stock}
                onChange={(e) => setForm({ ...form, current_stock: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Reorder Threshold / Min Qty</label>
              <input
                type="number"
                min="1"
                value={form.min_order_qty}
                onChange={(e) => setForm({ ...form, min_order_qty: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Lead Time (days)</label>
              <input
                type="number"
                min="1"
                value={form.lead_time_days}
                onChange={(e) => setForm({ ...form, lead_time_days: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Shelf Life (days)</label>
              <input
                type="number"
                min="1"
                value={form.shelf_life_days}
                onChange={(e) => setForm({ ...form, shelf_life_days: e.target.value })}
                className="w-full bg-[#111c33] border border-slate-700 p-2.5 rounded-xl text-white"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowProductModal(false)}
              className="px-3.5 py-2 text-xs rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => saveMut.mutate(form)}
              disabled={saveMut.isPending}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-teal-500 to-blue-600 text-white"
            >
              {saveMut.isPending ? "Saving..." : "Save Product"}
            </button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Confirm Product Archive"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg("")} />
          <p className="text-slate-300 leading-relaxed">
            Archive <strong className="text-white">{deleteTarget?.name}</strong> ({deleteTarget?.sku})?
            This hides the SKU from active inventory while preserving all historical sales records.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setDeleteTarget(null)}
              className="px-3.5 py-2 rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => deleteMut.mutate(deleteTarget.id)}
              disabled={deleteMut.isPending}
              className="px-4 py-2 rounded-xl font-semibold bg-rose-600 text-white hover:bg-rose-500"
            >
              {deleteMut.isPending ? "Archiving..." : "Archive Product"}
            </button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={showImport} onClose={() => setShowImport(false)} title="Import Real Store Products (CSV)">
        <div className="space-y-4">
          <p className="text-xs text-slate-400">
            To prevent mixing synthetic demo data with real store data, check the option below to clear demo data first when demo mode is active.
          </p>
          <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg("")} />
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full bg-[#111c33] border border-slate-700 rounded-xl p-3 text-xs font-mono text-slate-100"
          />
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={replaceDemo} onChange={(e) => setReplaceDemo(e.target.checked)} />
            <span>Clear synthetic demo data before importing live CSV</span>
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
              {importMut.isPending ? "Importing..." : "Import CSV"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
