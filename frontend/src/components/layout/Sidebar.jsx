import React from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  TrendingUp,
  ShieldAlert,
  ClipboardCheck,
  BrainCircuit,
  SlidersHorizontal,
  Store,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";

export const NAV_GROUPS = [
  {
    title: "Overview",
    items: [{ to: "/", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Store Operations",
    items: [
      { to: "/products", label: "Products", icon: Package },
      { to: "/sales", label: "Sales", icon: ShoppingCart },
    ],
  },
  {
    title: "AI Intelligence",
    items: [
      { to: "/forecasting", label: "AI Forecasting", icon: TrendingUp },
      { to: "/stockout-risk", label: "Stockout Risk", icon: ShieldAlert },
      { to: "/reorder", label: "Reorder Queue", icon: ClipboardCheck },
    ],
  },
  {
    title: "Decision Tools",
    items: [
      { to: "/explainability", label: "Explainable AI", icon: BrainCircuit },
      { to: "/simulator", label: "What-If Simulator", icon: SlidersHorizontal },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export function Sidebar({ collapsed, setCollapsed, mobileOpen, setMobileOpen }) {
  const navContent = (
    <div className="flex flex-col h-full">
      <div
        className={`border-b border-slate-800/80 flex gap-2 ${
          collapsed ? "flex-col items-center px-2 py-3.5" : "items-center justify-between px-4 py-4"
        }`}
      >
        <div className={`flex items-center gap-3 min-w-0 ${collapsed ? "justify-center" : ""}`}>
          <div className="w-9 h-9 rounded-lg bg-teal-600 flex items-center justify-center text-white font-bold shrink-0">
            <Store className="w-5 h-5" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight text-white truncate">MicroMarket AI</h1>
              <p className="text-[11px] text-teal-400 font-medium truncate">Retail Intelligence</p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 px-2.5 py-4 space-y-5 overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            {!collapsed && (
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.title}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  onClick={() => setMobileOpen(false)}
                  title={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      isActive
                        ? "bg-teal-500/15 text-teal-300 border-l-2 border-teal-400"
                        : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 border-l-2 border-transparent"
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="p-4 border-t border-slate-800/80">
          <div className="rounded-lg bg-[#0c1425] border border-slate-800 p-3">
            <p className="text-[11px] font-semibold text-slate-200">Single-Store Engine</p>
            <p className="text-[10px] text-slate-400 mt-0.5">Scikit-learn HGBR • SQLite</p>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[#080f1e] border-r border-slate-800/90 sticky top-0 h-screen transition-all duration-200 ${
          collapsed ? "w-[72px]" : "w-64"
        }`}
      >
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-[#080f1e] border-r border-slate-800 min-h-screen z-10">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
