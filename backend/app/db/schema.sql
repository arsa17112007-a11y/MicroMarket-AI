PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS store_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    store_name TEXT NOT NULL DEFAULT 'MicroMarket Store #1',
    data_mode TEXT NOT NULL DEFAULT 'EMPTY' CHECK (data_mode IN ('EMPTY', 'DEMO', 'LIVE')),
    demo_label TEXT NOT NULL DEFAULT 'Synthetic 90-Day Grocery Demo',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO store_meta (id, store_name, data_mode) VALUES (1, 'MicroMarket Store #1', 'EMPTY');

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    default_shelf_life_days INTEGER NOT NULL DEFAULT 30,
    perishability_tier TEXT NOT NULL CHECK (perishability_tier IN ('PERISHABLE', 'SEMI_PERISHABLE', 'STABLE'))
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
    selling_price REAL NOT NULL CHECK (selling_price >= 0),
    current_stock INTEGER NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
    lead_time_days INTEGER NOT NULL DEFAULT 3 CHECK (lead_time_days >= 1),
    shelf_life_days INTEGER NOT NULL DEFAULT 30 CHECK (shelf_life_days >= 1),
    min_order_qty INTEGER NOT NULL DEFAULT 1 CHECK (min_order_qty >= 1),
    supplier_name TEXT NOT NULL DEFAULT '',
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sale_date TEXT NOT NULL,
    quantity_sold INTEGER NOT NULL CHECK (quantity_sold >= 0),
    unit_price REAL NOT NULL CHECK (unit_price >= 0),
    promo_active INTEGER NOT NULL DEFAULT 0 CHECK (promo_active IN (0, 1)),
    discount_pct REAL NOT NULL DEFAULT 0.0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
    revenue REAL NOT NULL CHECK (revenue >= 0),
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sales_product_date ON sales_records(product_id, sale_date);
CREATE INDEX IF NOT EXISTS idx_sales_date ON sales_records(sale_date);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('SALE', 'RESTOCK', 'ADJUSTMENT', 'SPOILAGE')),
    quantity_delta INTEGER NOT NULL,
    stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
    notes TEXT NOT NULL DEFAULT '',
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS forecast_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    model_version TEXT NOT NULL,
    algorithm TEXT NOT NULL,
    horizon_days INTEGER NOT NULL CHECK (horizon_days >= 1),
    train_start_date TEXT NOT NULL,
    train_end_date TEXT NOT NULL,
    metrics_json TEXT NOT NULL,
    feature_importances_json TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS forecast_predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL REFERENCES forecast_runs(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    target_date TEXT NOT NULL,
    predicted_qty REAL NOT NULL CHECK (predicted_qty >= 0),
    lower_bound REAL NOT NULL CHECK (lower_bound >= 0),
    upper_bound REAL NOT NULL CHECK (upper_bound >= 0),
    explanation_json TEXT NOT NULL,
    UNIQUE(run_id, product_id, target_date)
);

CREATE INDEX IF NOT EXISTS idx_forecast_run_product ON forecast_predictions(run_id, product_id);

CREATE TABLE IF NOT EXISTS inventory_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL REFERENCES forecast_runs(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    current_stock INTEGER NOT NULL,
    forecasted_demand_horizon REAL NOT NULL,
    days_of_cover REAL NOT NULL,
    safety_stock REAL NOT NULL,
    reorder_point REAL NOT NULL,
    suggested_order_qty INTEGER NOT NULL,
    stockout_risk TEXT NOT NULL CHECK (stockout_risk IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
    spoilage_risk TEXT NOT NULL CHECK (spoilage_risk IN ('HIGH', 'MEDIUM', 'LOW')),
    estimated_order_cost REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ORDERED', 'DISMISSED')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
