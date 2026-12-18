import React, { useState } from "react";
import { useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Menu, RefreshCw, Sparkles, Trash2, User } from "lucide-react";
import { api } from "../../services/api";
import { Badge } from "../ui/Primitives";
import { NAV_ITEMS } from "./Sidebar";

export function Topbar({ onOpenMobileNav }) {
  const qc = useQueryClient();
  const location = useLocation();
  const currentNav = NAV_ITEMS.find((item) => item.to === location.pathname);
  const pageTitle = currentNav?.label || "Dashboard";
  const [statusNote, setStatusNote] = useState("");

  const { data: health } = useQuery({
    queryKey: ["health"],
    queryFn: api.getHealth,
    refetchInterval: 30000,
  });

  const seedMut = useMutation({
    mutationFn: () => api.seedDemo({ force: true, days: 90 }),
    onSuccess: () => {
      setStatusNote("90-day demo data loaded");
      qc.invalidateQueries();
      setTimeout(() => setStatusNote(""), 4000);
    },
    onError: (e) => setStatusNote(`Error: ${e.message}`),
  });

  const clearMut = useMutation({
    mutationFn: () => api.clearDemo(),
    onSuccess: () => {
      setStatusNote("Demo data cleared");
      qc.invalidateQueries();
      setTimeout(() => setStatusNote(""), 4000);
    },
    onError: (e) => setStatusNote(`Error: ${e.message}`),
  });

  const trainMut = useMutation({
    mutationFn: () => api.trainForecasts(14),
    onSuccess: (res) => {
      setStatusNote(`AI updated (run #${res?.run?.id || ""})`);
      qc.invalidateQueries();
      setTimeout(() => setStatusNote(""), 4000);
    },
    onError: (e) => setStatusNote(`Error: ${e.message}`),
  });

  const dataMode = health?.data_mode || "EMPTY";

  return (
    <header className="sticky top-0 z-30 bg-[#080f1e]/95 backdrop-blur-md border-b border-slate-800/90 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm sm:text-base font-bold text-white tracking-tight">{pageTitle}</h2>
            <Badge variant={dataMode}>
              {dataMode === "DEMO"
                ? "Synthetic Demo (90d)"
                : dataMode === "LIVE"
                  ? "Live Store Data"
                  : "Empty DB"}
            </Badge>
            {statusNote && <span className="text-[11px] text-teal-400 hidden sm:inline">• {statusNote}</span>}
          </div>
          <p className="text-[11px] text-slate-400 hidden sm:block">
            {health?.store_name || "MicroMarket Store #1"} • Single-Store Intelligence
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {dataMode !== "LIVE" && (
          <button
            type="button"
            onClick={() => seedMut.mutate()}
            disabled={seedMut.isPending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-violet-500/10 text-violet-300 border border-violet-500/30 hover:bg-violet-500/20 disabled:opacity-50 transition-colors"
          >
            <Database className="w-3.5 h-3.5" />
            {seedMut.isPending ? "Seeding..." : dataMode === "DEMO" ? "Reset Demo" : "Load 90d Demo"}
          </button>
        )}

        {dataMode === "DEMO" && (
          <button
            type="button"
            onClick={() => clearMut.mutate()}
            disabled={clearMut.isPending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 disabled:opacity-50 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Demo
          </button>
        )}

        <button
          type="button"
          onClick={() => trainMut.mutate()}
          disabled={trainMut.isPending || dataMode === "EMPTY"}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-500 disabled:opacity-40 transition-colors"
        >
          {trainMut.isPending ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          {trainMut.isPending ? "Training AI..." : "Train & Refresh AI"}
        </button>

        <div className="hidden md:flex items-center gap-2 pl-2 ml-1 border-l border-slate-800">
          <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-teal-400">
            <User className="w-4 h-4" />
          </div>
          <div className="leading-tight">
            <p className="text-xs font-medium text-slate-200">Store Ops</p>
            <p className="text-[10px] text-slate-400">Manager</p>
          </div>
        </div>
      </div>
    </header>
  );
}
