import React, { useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";

export function Card({ title, subtitle, action, children, className = "" }) {
  return (
    <section
      className={`bg-[#0c1425] rounded-xl border border-slate-800/90 shadow-sm shadow-black/25 ${className}`}
    >
      {(title || action) && (
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            {title && <h3 className="text-sm font-semibold text-slate-100 tracking-tight">{title}</h3>}
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

const BADGE_STYLES = {
  CRITICAL: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  HIGH: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  MEDIUM: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  LOW: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  DEMO: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  LIVE: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  EMPTY: "bg-slate-800 text-slate-300 border-slate-700",
  ORDERED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  PENDING: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  DISMISSED: "bg-slate-800 text-slate-400 border-slate-700",
};

export function Badge({ children, variant = "EMPTY" }) {
  const cls = BADGE_STYLES[variant] || BADGE_STYLES.EMPTY;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${cls}`}>
      {children}
    </span>
  );
}

export function KpiCard({ label, value, hint, icon: Icon, tone = "default" }) {
  const toneRing =
    tone === "danger"
      ? "text-rose-400 bg-rose-500/10 border-rose-500/20"
      : tone === "warning"
        ? "text-amber-400 bg-amber-500/10 border-amber-500/20"
        : tone === "success"
          ? "text-teal-400 bg-teal-500/10 border-teal-500/20"
          : "text-blue-400 bg-blue-500/10 border-blue-500/20";

  return (
    <div className="bg-[#0c1425] rounded-xl border border-slate-800/90 p-5 flex items-start justify-between gap-3 shadow-sm shadow-black/25 hover:border-slate-700 transition-colors">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
        <p className="text-xl sm:text-2xl font-bold text-white mt-1.5 tracking-tight leading-snug">{value}</p>
        {hint && <p className="text-xs text-slate-400 mt-1 leading-snug">{hint}</p>}
      </div>
      {Icon && (
        <div className={`p-2.5 rounded-lg border shrink-0 ${toneRing}`}>
          <Icon className="w-5 h-5" />
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="text-center py-14 px-6 bg-[#0c1425] rounded-xl border border-dashed border-slate-700/90">
      <h4 className="text-base font-semibold text-slate-100">{title}</h4>
      <p className="text-xs text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs">
      <div className="flex items-center gap-2">
        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss error" className="text-rose-300 hover:text-white">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function SuccessBanner({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div role="status" className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-teal-500/10 border border-teal-500/30 text-teal-200 text-xs">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss message" className="text-teal-300 hover:text-white">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function LoadingSpinner({ label = "Loading..." }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2.5 py-12 text-xs text-slate-400">
      <span className="w-4 h-4 rounded-full border-2 border-teal-500/30 border-t-teal-400 animate-spin" />
      <span>{label}</span>
    </div>
  );
}

export function ModalDialog({ open, onClose, title, children, maxWidth = "max-w-lg" }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="modal-dialog-title"
      className={`bg-[#0c1425] text-slate-100 border border-slate-700/90 rounded-xl p-0 w-full ${maxWidth} shadow-2xl shadow-black/60 backdrop:bg-slate-950/80`}
    >
      <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
        <h1 id="modal-dialog-title" className="text-sm font-bold text-white">
          {title}
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}
