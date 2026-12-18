# MicroMarket AI — System Architecture

## 1. High-Level Data Flow

```mermaid
flowchart LR
    UI["React + Vite + Tailwind UI"] -->|/api/v1/*| API["Flask Blueprints"]
    API --> SVC["Domain Services"]
    SVC --> DB[("SQLite (WAL + FK)")]
    SVC --> ML["Scikit-learn Pipeline"]
    ML --> STORE["Joblib Model Bundle"]
    ML --> DB
```

## 2. Backend Layers (`backend/app/`)

- **Routes (`routes/`)**: HTTP request parsing, input validation, and JSON serialization for `dashboard`, `products`, `sales`, `forecasts`, `inventory`, `explain`, and `simulator`.
- **Services (`services/`)**:
  - `product_service.py`: SKU CRUD, soft-delete (`is_active = 0`), and CSV import with `DEMO_MIX_PREVENTED` guard.
  - `sales_service.py`: Single and multi-item atomic sales transactions, stock deduction, oversell prevention (`INSUFFICIENT_STOCK`), and CSV sales import.
  - `forecast_service.py`: Coordinates ML training, saves `forecast_runs` + `forecast_predictions`, and generates `inventory_recommendations`.
  - `inventory_service.py`: Computes Safety Stock, Reorder Point (ROP), Days of Cover, perishability-capped Suggested Order Quantity, `risk_reason`, `reorder_reason`, and manual restock/adjustment movements.
  - `explain_service.py`: Combines global permutation importances with per-SKU recent-vs-predicted deltas, attribution buckets, and Phase 5 risk/reorder breakdowns.
  - `simulator_service.py`: Runs non-destructive baseline vs. scenario comparisons with historical price-response vs. assumption-based elasticity labeling.
  - `dashboard_service.py`: Aggregates live store KPIs, low-stock counts, 30-day sales summaries, and category-wise inventory totals.
- **Database (`db/`)**:
  - Tables: `store_meta`, `categories`, `products`, `sales_records`, `inventory_movements`, `forecast_runs`, `forecast_predictions`, `inventory_recommendations`.
  - Integrity: `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, `CHECK` constraints, and `is_demo` isolation flags.

## 3. Frontend Layers (`frontend/src/`)

- **Shell (`components/layout/`)**: `AppShell`, collapsible `Sidebar` (4 navigation groups), and `Topbar` (data mode badge, demo controls, AI refresh trigger).
- **State (`services/api.js` + TanStack Query)**: Centralized fetch client with structured `ApiClientError` handling and automatic cache invalidation on mutations.
- **Feature Modules (`features/`)**: Dedicated views for Dashboard, Products, Sales, AI Forecasting, Stockout Risk, Reorder Queue, Explainable AI, and What-If Simulator.
