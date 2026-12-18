import math
import random
from datetime import date, timedelta
from app.db.connection import create_connection, init_db

CATEGORIES = [
    ("Dairy & Eggs", 10, "PERISHABLE"),
    ("Fresh Produce", 5, "PERISHABLE"),
    ("Bakery", 4, "PERISHABLE"),
    ("Beverages", 90, "SEMI_PERISHABLE"),
    ("Pantry & Dry Goods", 365, "STABLE"),
]

# (sku, name, category_name, unit_cost, selling_price, current_stock, lead_time_days, shelf_life_days, min_order_qty, supplier_name, base_daily_demand)
PRODUCTS = [
    ("DRY-001", "Organic Whole Milk 1L", "Dairy & Eggs", 1.80, 3.29, 14, 2, 7, 12, "Valley Dairy Co.", 24),
    ("DRY-002", "Free-Range Eggs (12pk)", "Dairy & Eggs", 2.40, 4.49, 42, 2, 14, 10, "Valley Dairy Co.", 18),
    ("DRY-003", "Greek Yogurt Plain 500g", "Dairy & Eggs", 1.95, 3.79, 8, 3, 12, 8, "Alpine Creamery", 14),
    ("PRD-001", "Hass Avocados (Each)", "Fresh Produce", 0.75, 1.49, 18, 2, 5, 24, "GreenField Farms", 32),
    ("PRD-002", "Organic Bananas (1kg)", "Fresh Produce", 0.65, 1.39, 55, 2, 5, 20, "GreenField Farms", 28),
    ("PRD-003", "Baby Spinach 250g", "Fresh Produce", 1.10, 2.49, 5, 2, 4, 12, "GreenField Farms", 16),
    ("BAK-001", "Artisan Sourdough Loaf", "Bakery", 1.50, 4.25, 6, 1, 3, 8, "Hearth & Crumb", 15),
    ("BAK-002", "Butter Croissants (4pk)", "Bakery", 1.85, 4.99, 28, 1, 3, 6, "Hearth & Crumb", 12),
    ("BAK-003", "Whole Wheat Sandwich Bread", "Bakery", 1.10, 2.99, 19, 2, 6, 10, "City Bakers", 20),
    ("BEV-001", "Cold-Pressed Orange Juice 1L", "Beverages", 2.20, 4.79, 24, 3, 21, 12, "Citrus Grove", 14),
    ("BEV-002", "Sparkling Mineral Water 6pk", "Beverages", 2.50, 5.49, 64, 4, 180, 12, "Crystal Springs", 11),
    ("BEV-003", "Cold Brew Coffee 500ml", "Beverages", 1.75, 3.99, 9, 3, 45, 12, "RoastCraft", 13),
    ("PAN-001", "Extra Virgin Olive Oil 500ml", "Pantry & Dry Goods", 5.20, 9.99, 30, 5, 365, 6, "Mediterra Imports", 6),
    ("PAN-002", "Artisanal Spaghetti 500g", "Pantry & Dry Goods", 0.90, 2.29, 75, 4, 365, 15, "Mediterra Imports", 15),
    ("PAN-003", "Roasted Almond Butter 350g", "Pantry & Dry Goods", 3.80, 7.49, 22, 5, 240, 6, "NutHarvest", 7),
]


def clear_demo_data(db_path: str) -> dict:
    """Remove all synthetic demo records without touching any real data."""
    conn = create_connection(db_path)
    try:
        conn.execute("DELETE FROM inventory_recommendations WHERE run_id IN (SELECT id FROM forecast_runs WHERE is_demo = 1)")
        conn.execute("DELETE FROM forecast_predictions WHERE run_id IN (SELECT id FROM forecast_runs WHERE is_demo = 1)")
        conn.execute("DELETE FROM forecast_runs WHERE is_demo = 1")
        conn.execute("DELETE FROM inventory_movements WHERE is_demo = 1")
        conn.execute("DELETE FROM sales_records WHERE is_demo = 1")
        conn.execute("DELETE FROM products WHERE is_demo = 1")

        live_count = conn.execute("SELECT COUNT(*) AS cnt FROM products WHERE is_demo = 0").fetchone()["cnt"]
        next_mode = "LIVE" if live_count > 0 else "EMPTY"
        conn.execute(
            "UPDATE store_meta SET data_mode = ?, updated_at = datetime('now') WHERE id = 1",
            (next_mode,),
        )
        conn.commit()
        return {"cleared": True, "data_mode": next_mode}
    finally:
        conn.close()


def seed_database(
    db_path: str,
    days: int = 90,
    force: bool = False,
    seed: int = 42,
    reference_date: date | None = None,
) -> dict:
    """Seed reproducible 90-day synthetic grocery data. Never mixes with real live data."""
    init_db(db_path)
    conn = create_connection(db_path)
    rng = random.Random(seed)

    try:
        meta = conn.execute("SELECT data_mode FROM store_meta WHERE id = 1").fetchone()
        live_products = conn.execute("SELECT COUNT(*) AS cnt FROM products WHERE is_demo = 0").fetchone()["cnt"]
        live_sales = conn.execute("SELECT COUNT(*) AS cnt FROM sales_records WHERE is_demo = 0").fetchone()["cnt"]

        if live_products > 0 or live_sales > 0:
            return {
                "seeded": False,
                "reason": "Cannot seed synthetic demo data when real user data exists. Live records are protected.",
                "data_mode": meta["data_mode"] if meta else "LIVE",
            }

        existing_demo = conn.execute("SELECT COUNT(*) AS cnt FROM products WHERE is_demo = 1").fetchone()["cnt"]
        if existing_demo > 0 and not force:
            return {
                "seeded": False,
                "reason": "Demo data already exists",
                "products": existing_demo,
                "data_mode": "DEMO",
            }

        if force:
            conn.executescript(
                """
                DELETE FROM inventory_recommendations WHERE run_id IN (SELECT id FROM forecast_runs WHERE is_demo = 1);
                DELETE FROM forecast_predictions WHERE run_id IN (SELECT id FROM forecast_runs WHERE is_demo = 1);
                DELETE FROM forecast_runs WHERE is_demo = 1;
                DELETE FROM inventory_movements WHERE is_demo = 1;
                DELETE FROM sales_records WHERE is_demo = 1;
                DELETE FROM products WHERE is_demo = 1;
                """
            )

        category_ids: dict[str, int] = {}
        for name, shelf_life, tier in CATEGORIES:
            conn.execute(
                """
                INSERT INTO categories (name, default_shelf_life_days, perishability_tier)
                VALUES (?, ?, ?)
                ON CONFLICT(name) DO UPDATE SET
                    default_shelf_life_days = excluded.default_shelf_life_days,
                    perishability_tier = excluded.perishability_tier
                """,
                (name, shelf_life, tier),
            )
            row = conn.execute("SELECT id FROM categories WHERE name = ?", (name,)).fetchone()
            category_ids[name] = row["id"]

        product_rows = []
        for (
            sku,
            name,
            cat_name,
            unit_cost,
            selling_price,
            stock,
            lead_time,
            shelf_life,
            moq,
            supplier,
            base_demand,
        ) in PRODUCTS:
            cur = conn.execute(
                """
                INSERT INTO products (
                    sku, name, category_id, unit_cost, selling_price,
                    current_stock, lead_time_days, shelf_life_days,
                    min_order_qty, supplier_name, is_demo
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                """,
                (
                    sku,
                    name.strip(),
                    category_ids[cat_name],
                    unit_cost,
                    selling_price,
                    stock,
                    lead_time,
                    shelf_life,
                    moq,
                    supplier.strip(),
                ),
            )
            product_rows.append((cur.lastrowid, selling_price, base_demand, cat_name))
            conn.execute(
                """
                INSERT INTO inventory_movements (product_id, movement_type, quantity_delta, stock_after, notes, is_demo)
                VALUES (?, 'RESTOCK', ?, ?, 'Initial synthetic demo stock', 1)
                """,
                (cur.lastrowid, stock, stock),
            )

        end_date = reference_date or date.today()
        start_date = end_date - timedelta(days=days)
        sales_batch = []

        for day_offset in range(days):
            d = start_date + timedelta(days=day_offset)
            dow = d.weekday()  # 0=Mon .. 6=Sun
            weekend_boost = 1.32 if dow >= 4 else 0.94
            seasonal_wave = 1.0 + 0.08 * math.sin(2 * math.pi * day_offset / 30.0)

            for prod_id, base_price, base_demand, _cat_name in product_rows:
                promo_active = 1 if rng.random() < 0.14 else 0
                discount_pct = rng.choice([10.0, 15.0, 20.0]) if promo_active else 0.0
                effective_price = round(base_price * (1.0 - discount_pct / 100.0), 2)

                promo_lift = 1.0 + (discount_pct / 100.0) * 1.8 if promo_active else 1.0
                noise = rng.gauss(1.0, 0.12)
                expected = base_demand * weekend_boost * seasonal_wave * promo_lift * noise
                qty = max(1, int(round(expected)))
                revenue = round(qty * effective_price, 2)

                sales_batch.append(
                    (
                        prod_id,
                        d.isoformat(),
                        qty,
                        effective_price,
                        promo_active,
                        discount_pct,
                        revenue,
                        1,
                    )
                )

        conn.executemany(
            """
            INSERT INTO sales_records (
                product_id, sale_date, quantity_sold, unit_price,
                promo_active, discount_pct, revenue, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            sales_batch,
        )
        conn.execute(
            """
            UPDATE store_meta
            SET data_mode = 'DEMO',
                demo_label = 'SYNTHETIC DEMO DATA — 90-Day Grocery Dataset',
                updated_at = datetime('now')
            WHERE id = 1
            """
        )
        conn.commit()
        return {
            "seeded": True,
            "is_demo": True,
            "data_mode": "DEMO",
            "seed": seed,
            "categories": len(CATEGORIES),
            "products": len(PRODUCTS),
            "sales_records": len(sales_batch),
        }
    finally:
        conn.close()


if __name__ == "__main__":
    import argparse
    import json
    from app.config import Config

    parser = argparse.ArgumentParser(description="Seed MicroMarket AI with reproducible synthetic demo data.")
    parser.add_argument("--days", type=int, default=90, help="Number of historical days to generate (default: 90)")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for reproducibility (default: 42)")
    parser.add_argument("--force", action="store_true", help="Replace existing synthetic demo data (never touches live data)")
    args = parser.parse_args()

    result = seed_database(Config.DB_PATH, days=args.days, force=args.force, seed=args.seed)
    print(json.dumps(result, indent=2))
