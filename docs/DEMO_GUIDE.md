# MicroMarket AI — 5-Minute Hackathon Demo Guide

## 1. Project Introduction & Problem Statement
**MicroMarket AI** is an AI-powered retail demand forecasting and inventory intelligence platform built for **independent and neighborhood grocery stores**.
Small grocery stores face a daily balancing act: stocking enough fast-moving perishables (dairy, produce, bakery) to avoid stockouts while avoiding over-ordering that leads to costly spoilage. Unlike large supermarket chains, small grocers lack enterprise ERP and ML forecasting tools.

## 2. Target Users & Main Innovation
- **Target Users**: Independent grocery store owners, mini-mart operators, and store managers.
- **Main Innovation**: A closed-loop, single-store intelligence pipeline combining:
  - **Global Pooled ML Forecasting** (`HistGradientBoostingRegressor` with P10/P90 quantile intervals) evaluated chronologically against a 7-day moving average baseline, with honest sparse-history fallbacks.
  - **Perishability-Aware Smart Reorder Math**: 95% service-level Safety Stock + Reorder Point + shelf-life spoilage caps.
  - **Transparent Explainable AI (XAI)**: Chronological permutation importance + baseline-perturbation attribution in plain English.
  - **Non-Destructive What-If Simulator**: Interactive pricing, promotion, and demand-shock testing without mutating store records.
  - **Strict Demo vs. Live Data Isolation**: Synthetic demo data is explicitly labeled (`is_demo = 1`) and can never be mixed with real uploaded CSV data.

## 3. Technology Stack & AI Workflow
- **Frontend**: React 18, Vite 7, Tailwind CSS 3, TanStack Query, React Router, Recharts, Lucide React
- **Backend**: Python 3.12, Flask 3.1, SQLite (WAL mode + foreign keys)
- **AI/ML**: Scikit-learn (`HistGradientBoostingRegressor`, `permutation_importance`), Pandas, NumPy, Joblib

**End-to-End Workflow**:
`Product Catalog & Sales History` → `Leak-Free Lag/Rolling/Calendar Feature Engineering` → `Global Pooled HGBR Training & Chronological Validation` → `7/14/30-Day Demand Forecasts` → `Stockout Risk & Perishability-Capped Reorder Queue` → `Explainable AI & What-If Simulator`

---

## 4. 5-Minute Live Demonstration Sequence

| Time | Module | What to Show & Say |
| :--- | :--- | :--- |
| **0:00 – 0:45** | **Dashboard** (`/`) | Point out the **Synthetic Demo (90d)** badge (honest data labeling), Total Products (`15` SKUs), Inventory Units & Retail Value, 30-Day Revenue, Low-Stock Watchlist, 30-Day Historical Sales Trend, and Category-Wise Inventory chart. |
| **0:45 – 1:30** | **Products & Sales** (`/products`, `/sales`) | Show SKU search/category filter, margins, and CSV import (`replace_demo` safety). In **Sales**, log a quick multi-item sale and show how inventory deducts atomically and updates the Dashboard immediately. |
| **1:30 – 2:30** | **AI Forecasting** (`/forecasting`) | Toggle **7-Day View** and **30-Day View**, show the historical training window, `HistGradientBoostingRegressor` MAE/RMSE/wMAPE vs. 7-Day Moving Average Baseline, P10/P90 confidence bands, and explain sparse-history fallback handling. |
| **2:30 – 3:15** | **Stockout Risk & Reorder** (`/stockout-risk`, `/reorder`) | Sort the Stockout Risk Matrix by `Days of Cover` or `Stockout Risk`, highlight `Risk Reason` and `Spoilage Risk`. Switch to **Reorder Queue** to show Safety Stock, ROP, Suggested Order Qty, and explicit manual approval (`Approve & Restock`). |
| **3:15 – 4:00** | **Explainable AI** (`/explainability`) | Show global permutation importances, per-SKU recent-7d vs. predicted-daily delta, and the Stockout Risk & Reorder Calculation breakdown cards. |
| **4:00 – 5:00** | **What-If Simulator** (`/simulator`) | Adjust **Hypothetical Price Change** (`-10%`) and toggle **Run Promotion (`15% OFF`)**, click **Run What-If Simulation**, compare Baseline vs. Simulated demand/revenue/stock-depletion curves, and highlight the **Assumptions & Limitations** panel. |

---

## 5. Sample Judge Questions & Technical Answers

1. **Q: Why use a global pooled `HistGradientBoostingRegressor` instead of training a separate model per product?**
   - **A**: Individual SKUs in a small grocery store often have short or sparse histories (e.g., 14–90 days). Pooling across all SKUs lets the model learn shared day-of-week, promotion, and price-response patterns while distinguishing SKUs via category, shelf-life, and rolling lag features. SKUs with `< 14` days of sales fall back cleanly to a category/recent moving average without fabricating confidence intervals.
2. **Q: How do you prevent data leakage in time-series forecasting?**
   - **A**: All lag (`lag_1`, `lag_7`, `lag_14`) and rolling features (`rolling_mean_7`, `rolling_std_7`, `rolling_mean_28`) are shifted by at least 1 day after densifying missing dates with `0`. Validation uses a strict chronological holdout (the last 14 days), never a random train/test split.
3. **Q: How do you handle perishables differently from pantry items?**
   - **A**: In `inventory_service.py`, target stock for `PERISHABLE` and `SEMI_PERISHABLE` categories is capped against `0.95 * avg_daily * shelf_life_days`, and `spoilage_risk` flags SKUs whose current stock exceeds shelf-life demand.
4. **Q: Are your XAI explanations using SHAP?**
   - **A**: No—we honestly report our exact method: `Chronological Permutation Importance` on the validation fold for global drivers, and `Baseline-Perturbation Attribution` (comparing predictions against a neutral non-promo, baseline-price weekday state) for per-SKU drivers.
5. **Q: What happens if a user uploads real store CSVs while demo data is loaded?**
   - **A**: The backend enforces `409 DEMO_MIX_PREVENTED` unless the user explicitly chooses to clear demo data first (`replace_demo: true`), ensuring synthetic and real records never mix.

---

## 6. Known Limitations & Future Improvements
- **Limitations**: Single-store scope without authentication in v1.0; SQLite single-writer concurrency on free-tier hosting; What-If price elasticity falls back to a `-0.8` assumption when a SKU has insufficient historical price variation.
- **Future Roadmap**: Multi-store support with PostgreSQL, automated POS webhook ingestion, supplier purchase-order PDF/email export, and holiday/weather calendar enrichment.
