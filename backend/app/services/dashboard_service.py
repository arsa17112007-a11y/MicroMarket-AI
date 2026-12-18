import json
from app.db.connection import get_db


def get_dashboard_summary() -> dict:
    with get_db() as conn:
        meta = conn.execute("SELECT store_name, data_mode, demo_label FROM store_meta WHERE id = 1").fetchone()
        inv_stats = conn.execute(
            """
            SELECT
                COUNT(*) AS active_skus,
                COALESCE(SUM(current_stock), 0) AS total_units_on_hand,
                ROUND(COALESCE(SUM(current_stock * unit_cost), 0), 2) AS inventory_cost_value,
                ROUND(COALESCE(SUM(current_stock * selling_price), 0), 2) AS inventory_retail_value,
                COALESCE(SUM(CASE WHEN current_stock <= min_order_qty THEN 1 ELSE 0 END), 0) AS low_stock_count
            FROM products
            WHERE is_active = 1
            """
        ).fetchone()

        sales_all = conn.execute(
            """
            SELECT
                COUNT(*) AS total_sales_records,
                COALESCE(SUM(quantity_sold), 0) AS total_units_sold,
                ROUND(COALESCE(SUM(revenue), 0), 2) AS total_revenue
            FROM sales_records
            """
        ).fetchone()

        sales_30d = conn.execute(
            """
            SELECT
                COALESCE(SUM(quantity_sold), 0) AS units_30d,
                ROUND(COALESCE(SUM(revenue), 0), 2) AS revenue_30d
            FROM sales_records
            WHERE sale_date >= date((SELECT MAX(sale_date) FROM sales_records), '-29 days')
            """
        ).fetchone()

        category_breakdown = conn.execute(
            """
            WITH inv_by_cat AS (
                SELECT
                    category_id,
                    COUNT(*) AS sku_count,
                    COALESCE(SUM(current_stock), 0) AS inventory_units,
                    ROUND(COALESCE(SUM(current_stock * selling_price), 0), 2) AS inventory_value
                FROM products
                WHERE is_active = 1
                GROUP BY category_id
            ),
            sales_by_cat AS (
                SELECT
                    p.category_id,
                    COALESCE(SUM(s.quantity_sold), 0) AS units_sold,
                    ROUND(COALESCE(SUM(s.revenue), 0), 2) AS revenue
                FROM products p
                JOIN sales_records s ON s.product_id = p.id
                WHERE p.is_active = 1
                GROUP BY p.category_id
            )
            SELECT
                c.name AS category,
                COALESCE(i.sku_count, 0) AS sku_count,
                COALESCE(i.inventory_units, 0) AS inventory_units,
                COALESCE(i.inventory_value, 0.0) AS inventory_value,
                COALESCE(sc.units_sold, 0) AS units_sold,
                COALESCE(sc.revenue, 0.0) AS revenue
            FROM categories c
            LEFT JOIN inv_by_cat i ON i.category_id = c.id
            LEFT JOIN sales_by_cat sc ON sc.category_id = c.id
            ORDER BY revenue DESC
            """
        ).fetchall()

        low_stock_products = conn.execute(
            """
            SELECT p.id, p.sku, p.name, p.current_stock, p.min_order_qty, c.name AS category_name
            FROM products p
            JOIN categories c ON p.category_id = c.id
            WHERE p.is_active = 1 AND p.current_stock <= p.min_order_qty
            ORDER BY (p.current_stock - p.min_order_qty) ASC, p.current_stock ASC
            LIMIT 6
            """
        ).fetchall()

        top_movers = conn.execute(
            """
            SELECT
                p.id, p.sku, p.name, p.current_stock, c.name AS category_name,
                COALESCE(SUM(s.quantity_sold), 0) AS total_units,
                ROUND(COALESCE(SUM(s.revenue), 0), 2) AS total_revenue
            FROM products p
            JOIN categories c ON p.category_id = c.id
            LEFT JOIN sales_records s ON s.product_id = p.id
            WHERE p.is_active = 1
            GROUP BY p.id
            ORDER BY total_units DESC
            LIMIT 5
            """
        ).fetchall()

        latest_run = conn.execute("SELECT * FROM forecast_runs ORDER BY id DESC LIMIT 1").fetchone()
        forecast_7d_revenue = 0.0
        critical_alerts = 0
        high_alerts = 0
        spoilage_alerts = 0
        model_metrics = None
        top_alerts = []

        if latest_run:
            model_metrics = json.loads(latest_run["metrics_json"])
            f_rev = conn.execute(
                """
                SELECT ROUND(COALESCE(SUM(fp.predicted_qty * p.selling_price), 0), 2) AS rev
                FROM forecast_predictions fp
                JOIN products p ON fp.product_id = p.id
                WHERE fp.run_id = ?
                  AND fp.target_date <= date((SELECT MIN(target_date) FROM forecast_predictions WHERE run_id = ?), '+6 days')
                """,
                (latest_run["id"], latest_run["id"]),
            ).fetchone()
            forecast_7d_revenue = f_rev["rev"] if f_rev else 0.0

            counts = conn.execute(
                """
                SELECT
                    SUM(CASE WHEN stockout_risk = 'CRITICAL' AND status = 'PENDING' THEN 1 ELSE 0 END) AS critical_cnt,
                    SUM(CASE WHEN stockout_risk = 'HIGH' AND status = 'PENDING' THEN 1 ELSE 0 END) AS high_cnt,
                    SUM(CASE WHEN spoilage_risk = 'HIGH' THEN 1 ELSE 0 END) AS spoilage_cnt
                FROM inventory_recommendations
                WHERE run_id = ?
                """,
                (latest_run["id"],),
            ).fetchone()
            critical_alerts = int(counts["critical_cnt"] or 0)
            high_alerts = int(counts["high_cnt"] or 0)
            spoilage_alerts = int(counts["spoilage_cnt"] or 0)

            alert_rows = conn.execute(
                """
                SELECT r.id, r.product_id, p.sku, p.name AS product_name, r.current_stock,
                       r.days_of_cover, r.suggested_order_qty, r.stockout_risk, r.spoilage_risk
                FROM inventory_recommendations r
                JOIN products p ON r.product_id = p.id
                WHERE r.run_id = ? AND r.status = 'PENDING'
                  AND (r.stockout_risk IN ('CRITICAL', 'HIGH') OR r.spoilage_risk = 'HIGH')
                ORDER BY
                    CASE r.stockout_risk WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END,
                    r.days_of_cover ASC
                LIMIT 6
                """,
                (latest_run["id"],),
            ).fetchall()
            top_alerts = [dict(a) for a in alert_rows]

        return {
            "store_meta": dict(meta) if meta else {},
            "kpis": {
                **dict(inv_stats),
                "total_sales_records": int(sales_all["total_sales_records"] or 0),
                "total_units_sold": int(sales_all["total_units_sold"] or 0),
                "total_revenue": float(sales_all["total_revenue"] or 0.0),
                "units_30d": int(sales_30d["units_30d"] or 0),
                "revenue_30d": float(sales_30d["revenue_30d"] or 0.0),
                "forecast_7d_revenue": forecast_7d_revenue,
                "critical_alerts": critical_alerts,
                "high_alerts": high_alerts,
                "spoilage_alerts": spoilage_alerts,
            },
            "model_metrics": model_metrics,
            "category_breakdown": [dict(c) for c in category_breakdown],
            "top_movers": [dict(m) for m in top_movers],
            "top_alerts": top_alerts,
            "low_stock_products": [dict(p) for p in low_stock_products],
        }
