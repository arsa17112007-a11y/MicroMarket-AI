# MicroMarket AI

**AI-Powered Retail Demand Forecasting & Inventory Intelligence Platform for Small Grocery Stores**

MicroMarket AI is a full-stack retail analytics platform built for independent and neighborhood grocery stores. It combines transactional inventory tracking, Scikit-learn demand forecasting, stockout and spoilage risk detection, smart reorder recommendations, explainable AI (XAI), and a non-destructive What-If pricing/promotion simulator in a unified dark-navy SaaS dashboard.

---

## 1. Problem Statement & Solution

### Problem
Small grocery stores operate on thin margins with high-turn perishable goods (dairy, produce, bakery) alongside shelf-stable pantry items. Without enterprise ERP tools, store owners rely on manual guesswork—leading to frequent stockouts on fast-moving items, costly spoilage on over-ordered perishables, and zero visibility into how promotions or price changes affect demand.

### Proposed Solution
MicroMarket AI provides a lightweight, single-store intelligence loop backed by SQLite and Scikit-learn:
1. **Track** SKUs, supplier lead times, shelf life, and daily sales with atomic stock updates.
2. **Forecast** 7-day, 14-day, and 30-day SKU demand using a global pooled `HistGradientBoostingRegressor` with chronological validation and sparse-history fallbacks.
3. **Prevent** stockouts and waste via automated Reorder Points (ROP), Safety Stock, Days of Cover, and perishability-capped order quantities.
4. **Explain & Simulate** every forecast and recommendation with transparent feature attributions and a non-destructive What-If Scenario Simulator.

### Target Users & Real-World Impact
- **Target Users**: Independent grocery store owners, neighborhood mini-marts, and store operations managers.
- **Impact**: Reduces stockouts on high-velocity essentials, prevents over-ordering of short-shelf-life perishables, and replaces guesswork with auditable, data-backed restock decisions.

---

## 2. Key Features

- **Executive Dashboard**: Real-time Total Products, Inventory Quantities & Retail Valuation, Total & 30-Day Sales Summaries, Low-Stock Watchlist, 30-Day Historical Sales Trend, Category-Wise Inventory Bar Chart, and Chronological Model Validation Summary.
- **Product Management**: Full SKU CRUD, soft-delete archiving (preserving historical sales), search & category filtering, pagination, margin calculation, and CSV import with strict demo/live isolation.
- **Sales Management**: Single and multi-product atomic basket entry (auto-deducting inventory and logging `inventory_movements`), oversell prevention (`409 INSUFFICIENT_STOCK`), 30-day revenue trend chart, and row-validated CSV sales import.
- **AI Demand Forecasting**: 7-day, 14-day, and 30-day SKU demand forecasts using a global pooled `HistGradientBoostingRegressor` with P10/P90 quantile intervals, chronological holdout evaluation against a 7-day moving average baseline, and honest sparse-history fallbacks.
- **Stockout Risk & Smart Reorder Intelligence**: Sortable SKU Risk Matrix (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW` stockout risk + `HIGH`/`MEDIUM`/`LOW` spoilage risk), Days-of-Cover vs. Lead-Time indicators, Safety Stock, Reorder Point, perishability-capped Suggested Order Quantities, explicit `risk_reason` / `reorder_reason` rationales, and manual Approve & Restock workflow.
- **Explainable AI (XAI) & Decision Insights**: Global chronological permutation importances, per-SKU recent-vs-predicted demand deltas, bucketed attribution charts, Stockout Risk & Reorder calculation breakdowns, and expandable AI Decision Insights.
- **What-If Scenario Simulator**: Non-destructive testing of hypothetical price changes, promotions/discounts, external demand shocks, lead-time overrides, and starting stock—with percentage deltas, stock-depletion trajectories, and explicit assumption/limitation disclosures.

---

## 3. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 18, Vite 7, Tailwind CSS 3, TanStack Query, React Router, Recharts, Lucide React |
| **Backend** | Python 3.12, Flask 3.1, Flask-CORS |
| **Database** | SQLite (WAL mode, foreign keys & `CHECK` constraints enabled) |
| **AI / ML** | Scikit-learn (`HistGradientBoostingRegressor`, `permutation_importance`), Pandas, NumPy, Joblib |
| **Testing** | Pytest (27 automated unit & integration tests) |

---

## 4. System Architecture & Folder Structure

```text
MicroMarket-AI/
├── backend/
│   ├── app/
│   │   ├── __init__.py              # Flask app factory, CORS, health & demo/clear endpoints
│   │   ├── config.py                # DB, ML artifact, CORS, and inventory math config
│   │   ├── errors.py                # Unified JSON error envelope
│   │   ├── db/
│   │   │   ├── connection.py        # SQLite connection helper (foreign_keys=ON, WAL)
│   │   │   ├── schema.sql           # DDL for store_meta, categories, products, sales, forecasts
│   │   │   └── seed.py              # Reproducible 90-day synthetic grocery seeder & CLI
│   │   ├── routes/                  # HTTP Blueprints (/api/v1/*)
│   │   ├── services/                # Business logic & atomic DB transactions
│   │   └── ml/                      # Feature engineering, HGBR trainer, forecaster, explainer
│   ├── tests/                       # Pytest suite (27 tests)
│   ├── requirements.txt
│   └── run.py
├── frontend/
│   ├── src/
│   │   ├── components/              # AppShell, Sidebar, Topbar, UI Primitives
│   │   ├── features/                # Dashboard, Products, Sales, Forecasting, Risk, Reorder, XAI, Simulator
│   │   ├── services/api.js          # Centralized API client
│   │   └── utils/formatters.js
│   ├── package.json
│   └── vite.config.js               # Proxies /api -> http://127.0.0.1:5000
├── data/                            # Local SQLite DB directory (gitignored)
├── .env.example
├── .gitignore
└── README.md
```

---

## 5. AI Forecasting, Inventory & XAI Methodology

### Demand Forecasting
- **Feature Engineering**: Daily sales are densified per SKU (filling missing dates with `0` units). Features include calendar signals (`day_of_week`, `is_weekend`, `day_of_month`, `month`, cyclical `sin_dow`/`cos_dow`), leak-free shifted lags (`lag_1`, `lag_7`, `lag_14`), rolling averages (`rolling_mean_7`, `rolling_std_7`, `rolling_mean_28`), pricing (`unit_price`, `price_ratio_vs_30d`), promotions (`promo_active`, `discount_pct`), and product attributes (`category_id`, `shelf_life_days`, `perishability_code`).
- **Model & Chronological Validation**: Global pooled `HistGradientBoostingRegressor` evaluated strictly on the last 14 chronological days (never randomly shuffled) and compared against a 7-day moving average baseline using MAE, RMSE, and weighted MAPE (`wMAPE`). Companion `loss="quantile"` (`0.1` / `0.9`) models produce P10/P90 bounds.
- **Fallback Handling**: SKUs with `< 14` days of sales history use a category/recent moving-average fallback (`CategoryMovingAverageFallback`), explicitly flagged as limited reliability with statistical confidence intervals omitted.

### Stockout Risk & Smart Reorder Logic
- **Safety Stock**: $SS = Z \cdot \sigma_{\text{daily}} \cdot \sqrt{L}$ ($Z = 1.65$ for 95% service level, $L =$ supplier lead time).
- **Reorder Point**: $ROP = \text{Lead-Time Demand} + SS$.
- **Risk Tiers**: `CRITICAL` (`stock == 0` or `days_of_cover < lead_time`), `HIGH` (`stock <= ROP`), `MEDIUM` (`stock <= 1.25 * ROP`), `LOW` (healthy buffer).
- **Suggested Order Quantity**: Covers `lead_time + 7-day review + SS`, capped at 95% of `shelf_life_days` demand for perishables, rounded up to `min_order_qty`. Never modifies inventory automatically—requires explicit manager approval.

### Explainable AI & What-If Simulator
- **XAI**: Uses chronological `permutation_importance` for global model drivers and baseline-perturbation attribution for per-SKU drivers (grouped into *Recent Sales Momentum*, *Day-of-Week & Seasonality*, *Promotions & Discounts*, and *Pricing Effect*).
- **What-If Simulator**: Runs non-destructive inference for price, promotion, demand-shock, lead-time, and stock overrides. When a SKU lacks sufficient historical price variation (`< 20` days or `< 2` distinct prices), the simulator labels the run `ASSUMPTION_BASED` using a transparent `-0.8` elasticity assumption.

---

## 6. Screenshots

> *Screenshots can be added here prior to final hackathon submission:*
> - `[Screenshot Placeholder: Executive Store Overview Dashboard]`
> - `[Screenshot Placeholder: AI Demand Forecasting (7-Day / 30-Day + P10/P90 Bands)]`
> - `[Screenshot Placeholder: Stockout & Spoilage Risk Matrix]`
> - `[Screenshot Placeholder: Explainable AI & Decision Insights]`
> - `[Screenshot Placeholder: What-If Scenario Simulator]`

---

## 7. Installation & Running Locally (Windows PowerShell)

### Prerequisites
- **Python 3.12**
- **Node.js 20+** and **npm**

### 1. Backend Setup & Seed Demo Data
```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt

# Optional: seed reproducible 90-day synthetic grocery demo data
.\.venv\Scripts\python.exe -m app.db.seed

# Start Flask API server (http://127.0.0.1:5000)
.\.venv\Scripts\python.exe run.py
```

### 2. Frontend Setup & Dev Server
Open a second PowerShell terminal in the project root:
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser. Vite proxies `/api` requests to `http://127.0.0.1:5000`.

### 3. Environment Variables
Copy `.env.example` to `.env` if you need custom paths or CORS origins:
- `MICROMARKET_DB_PATH` — SQLite database path (default: `../data/micromarket.db`)
- `MICROMARKET_ML_DIR` — Directory for `.joblib` model bundles (default: `./ml_artifacts`)
- `CORS_ORIGINS` — Comma-separated allowed origins (default: `http://localhost:5173,http://127.0.0.1:5173`)

---

## 8. API Overview (`/api/v1`)

| Module | Method & Endpoint | Description |
| :--- | :--- | :--- |
| **System** | `GET /api/v1/health` | Service status & active `data_mode` (`EMPTY` / `DEMO` / `LIVE`) |
| | `POST /api/v1/system/seed-demo` | Seed reproducible 90-day synthetic grocery dataset |
| | `POST /api/v1/system/clear-demo` | Remove synthetic demo records without touching live data |
| **Dashboard** | `GET /api/v1/dashboard/summary` | KPIs, category inventory/revenue, alerts, model validation |
| **Products** | `GET /api/v1/products` | List/search/filter SKUs |
| | `POST /api/v1/products` | Create SKU |
| | `PUT /api/v1/products/:id` | Update SKU |
| | `DELETE /api/v1/products/:id` | Archive SKU (`is_active = 0`, preserves historical sales) |
| | `POST /api/v1/products/import` | Bulk CSV import (with `replace_demo` guard) |
| **Sales** | `GET /api/v1/sales` | List sales transactions |
| | `POST /api/v1/sales` | Record single or multi-item sale (atomic stock deduction) |
| | `POST /api/v1/sales/import` | Bulk CSV sales import with row-level validation |
| | `GET /api/v1/sales/daily-summary` | Aggregated daily units & revenue |
| **Forecasting** | `POST /api/v1/forecasts/train` | Train model, evaluate chronologically, generate 7/14/30d forecasts |
| | `GET /api/v1/forecasts/latest` | Latest forecast run metadata & accuracy metrics |
| | `GET /api/v1/forecasts/products/:id` | SKU historical sales + predicted demand + bounds |
| **Inventory** | `GET /api/v1/inventory/recommendations` | Stockout/spoilage risk & reorder recommendations |
| | `POST /api/v1/inventory/recommendations/:id/action` | Approve (`ORDERED`) or dismiss (`DISMISSED`) recommendation |
| | `POST /api/v1/inventory/adjust` | Manual `RESTOCK`, `ADJUSTMENT`, or `SPOILAGE` movement |
| **Explainable AI** | `GET /api/v1/explain/global` | Global permutation importances & decision insights |
| | `GET /api/v1/explain/products/:id` | Per-SKU forecast, risk, and reorder explanations |
| **Simulator** | `POST /api/v1/simulate` | Non-destructive What-If pricing/promotion/shock simulation |

---

## 9. Testing

### Backend Automated Tests (`pytest`)
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
Covers 27 tests across database constraints, seed isolation, product/sales transactions, CSV validation, forecasting, inventory risk/reorder edge cases, XAI consistency, What-If simulation, and persistence across app restarts.

### Frontend Production Build
```powershell
cd frontend
npm run build
```

---

## 10. Synthetic Demo Data Disclosure & Known Limitations

- **Synthetic Demo Data**: The 90-day grocery dataset (5 categories, 15 SKUs, 1,350 sales records) is synthetically generated (`seed=42`) for demonstration purposes and is explicitly labeled `SYNTHETIC DEMO DATA` (`is_demo = 1`) in the database, API responses, and UI. Real uploaded CSV data (`is_demo = 0`) is strictly isolated and cannot be mixed with demo data.
- **Known Limitations**:
  - Designed for **single-store** operation without multi-branch aggregation or user authentication in v1.0.
  - What-If price elasticity falls back to a `-0.8` assumption when a SKU lacks historical price variation.
  - Vite bundle includes Recharts in the main chunk (`~750 kB` minified).
