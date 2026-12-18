import json
from datetime import date, timedelta
import numpy as np
import pandas as pd
from flask import current_app

from app.db.connection import get_db
from app.errors import ApiError
from app.ml.forecaster import forecast_product_horizon
from app.ml.trainer import train_demand_model
from app.services.inventory_service import compute_sku_inventory_metrics


def train_and_generate_forecasts(horizon_days: int = 14) -> dict:
    horizon_days = max(1, min(int(horizon_days), 60))

    with get_db() as conn:
        meta = conn.execute("SELECT data_mode FROM store_meta WHERE id = 1").fetchone()
        is_demo = 1 if (meta and meta["data_mode"] == "DEMO") else 0

        products_rows = conn.execute(
            """
            SELECT p.*, c.name AS category_name, c.perishability_tier
            FROM products p
            JOIN categories c ON p.category_id = c.id
            WHERE p.is_active = 1
            """
        ).fetchall()
        sales_rows = conn.execute(
            """
            SELECT product_id, sale_date, quantity_sold, unit_price, promo_active, discount_pct
            FROM sales_records
            ORDER BY sale_date ASC
            """
        ).fetchall()

        if not products_rows or not sales_rows:
            raise ApiError(
                "INSUFFICIENT_DATA",
                "Need at least one active product and sales history to train AI forecasts.",
                400,
            )

        products_df = pd.DataFrame([dict(r) for r in products_rows])
        sales_df = pd.DataFrame([dict(r) for r in sales_rows])

        train_result = train_demand_model(
            products_df=products_df,
            sales_df=sales_df,
            artifacts_dir=current_app.config["ML_ARTIFACTS_PATH"],
        )
        bundle = train_result["bundle"]

        # Category daily average for cold-start fallback
        merged = sales_df.merge(products_df[["id", "category_id"]], left_on="product_id", right_on="id", how="left")
        cat_avgs = merged.groupby("category_id")["quantity_sold"].mean().to_dict()
        global_avg = float(sales_df["quantity_sold"].mean()) if not sales_df.empty else 5.0

        cur = conn.execute(
            """
            INSERT INTO forecast_runs (
                model_version, algorithm, horizon_days,
                train_start_date, train_end_date,
                metrics_json, feature_importances_json, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                bundle["model_version"],
                bundle["algorithm"],
                horizon_days,
                train_result["train_start_date"],
                train_result["train_end_date"],
                json.dumps(train_result["metrics"]),
                json.dumps(train_result["feature_importances"]),
                is_demo,
            ),
        )
        run_id = cur.lastrowid

        max_sale_date = pd.to_datetime(sales_df["sale_date"]).max().date()
        forecast_start = max(date.today(), max_sale_date + timedelta(days=1))

        pred_batch = []
        rec_batch = []
        z = current_app.config.get("DEFAULT_SERVICE_LEVEL_Z", 1.65)
        review_days = current_app.config.get("REVIEW_PERIOD_DAYS", 7)

        for prod in products_rows:
            prod_dict = dict(prod)
            pid = prod_dict["id"]
            p_sales = sales_df[sales_df["product_id"] == pid].copy()
            cat_avg = float(cat_avgs.get(prod_dict["category_id"], global_avg))

            preds = forecast_product_horizon(
                bundle=bundle,
                product=prod_dict,
                product_sales_df=p_sales,
                category_daily_avg=cat_avg,
                start_date=forecast_start,
                horizon_days=horizon_days,
            )

            for item in preds:
                pred_batch.append(
                    (
                        run_id,
                        pid,
                        item["target_date"],
                        item["predicted_qty"],
                        item["lower_bound"],
                        item["upper_bound"],
                        json.dumps(item["explanation"]),
                    )
                )

            daily_std = float(p_sales["quantity_sold"].tail(30).std(ddof=1)) if len(p_sales) > 1 else bundle["residual_std"]
            if np.isnan(daily_std):
                daily_std = bundle["residual_std"]

            inv = compute_sku_inventory_metrics(
                product=prod_dict,
                daily_predictions=[x["predicted_qty"] for x in preds],
                daily_std=daily_std,
                service_level_z=z,
                review_period_days=review_days,
            )
            rec_batch.append(
                (
                    run_id,
                    pid,
                    inv["current_stock"],
                    inv["forecasted_demand_horizon"],
                    inv["days_of_cover"],
                    inv["safety_stock"],
                    inv["reorder_point"],
                    inv["suggested_order_qty"],
                    inv["stockout_risk"],
                    inv["spoilage_risk"],
                    inv["estimated_order_cost"],
                )
            )

        conn.executemany(
            """
            INSERT INTO forecast_predictions (
                run_id, product_id, target_date, predicted_qty,
                lower_bound, upper_bound, explanation_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            pred_batch,
        )
        conn.executemany(
            """
            INSERT INTO inventory_recommendations (
                run_id, product_id, current_stock, forecasted_demand_horizon,
                days_of_cover, safety_stock, reorder_point, suggested_order_qty,
                stockout_risk, spoilage_risk, estimated_order_cost
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rec_batch,
        )

    return get_latest_forecast_run()


def get_latest_forecast_run() -> dict | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM forecast_runs ORDER BY id DESC LIMIT 1").fetchone()
        if not row:
            return None
        d = dict(row)
        d["metrics"] = json.loads(d.pop("metrics_json"))
        d["feature_importances"] = json.loads(d.pop("feature_importances_json"))
        return d


def get_product_forecast(product_id: int) -> dict:
    with get_db() as conn:
        prod = conn.execute(
            """
            SELECT p.*, c.name AS category_name, c.perishability_tier
            FROM products p
            JOIN categories c ON p.category_id = c.id
            WHERE p.id = ?
            """,
            (product_id,),
        ).fetchone()
        if not prod:
            raise ApiError("NOT_FOUND", f"Product {product_id} not found", 404)

        history = conn.execute(
            """
            SELECT sale_date, SUM(quantity_sold) AS actual_qty, ROUND(SUM(revenue), 2) AS revenue
            FROM sales_records
            WHERE product_id = ?
            GROUP BY sale_date
            ORDER BY sale_date DESC
            LIMIT 30
            """,
            (product_id,),
        ).fetchall()

        latest = conn.execute(
            """
            SELECT id, model_version, algorithm, horizon_days, train_start_date, train_end_date, created_at
            FROM forecast_runs
            ORDER BY id DESC LIMIT 1
            """
        ).fetchone()
        forecasts = []
        if latest:
            f_rows = conn.execute(
                """
                SELECT target_date, predicted_qty, lower_bound, upper_bound, explanation_json
                FROM forecast_predictions
                WHERE run_id = ? AND product_id = ?
                ORDER BY target_date ASC
                """,
                (latest["id"], product_id),
            ).fetchall()
            for r in f_rows:
                item = dict(r)
                item["explanation"] = json.loads(item.pop("explanation_json"))
                forecasts.append(item)

        return {
            "product": dict(prod),
            "run": dict(latest) if latest else None,
            "history": [dict(r) for r in reversed(history)],
            "forecasts": forecasts,
        }
