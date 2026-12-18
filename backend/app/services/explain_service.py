import json
from app.db.connection import get_db
from app.errors import ApiError
from app.ml.explainer import enrich_global_importances
from app.services.inventory_service import _build_risk_and_reorder_reasons


def get_global_explainability() -> dict:
    with get_db() as conn:
        latest = conn.execute(
            """
            SELECT id, model_version, algorithm, horizon_days, metrics_json, feature_importances_json, is_demo, created_at
            FROM forecast_runs
            ORDER BY id DESC LIMIT 1
            """
        ).fetchone()
        if not latest:
            return {"available": False, "message": "Train the AI forecasting model first to view explainability."}

        raw_imp = json.loads(latest["feature_importances_json"])
        enriched = enrich_global_importances(raw_imp)

        # Build store-wide Decision Insights from actual forecasts, recent sales, and inventory recommendations
        rec_rows = conn.execute(
            """
            SELECT r.*, p.sku, p.name AS product_name, p.lead_time_days, p.shelf_life_days, p.min_order_qty,
                   c.name AS category_name
            FROM inventory_recommendations r
            JOIN products p ON r.product_id = p.id
            JOIN categories c ON p.category_id = c.id
            WHERE r.run_id = ? AND p.is_active = 1
            ORDER BY
                CASE r.stockout_risk WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END,
                r.days_of_cover ASC
            """,
            (latest["id"],),
        ).fetchall()

        insights = []
        for rec in rec_rows[:6]:
            item = dict(rec)
            risk_reason, reorder_reason, urgency = _build_risk_and_reorder_reasons(
                current_stock=item["current_stock"],
                days_of_cover=item["days_of_cover"],
                lead_time=item["lead_time_days"],
                shelf_life=item["shelf_life_days"],
                rop=item["reorder_point"],
                safety_stock=item["safety_stock"],
                suggested_qty=item["suggested_order_qty"],
                moq=item["min_order_qty"],
                stockout_risk=item["stockout_risk"],
            )
            insights.append(
                {
                    "product_id": item["product_id"],
                    "sku": item["sku"],
                    "product_name": item["product_name"],
                    "category_name": item["category_name"],
                    "stockout_risk": item["stockout_risk"],
                    "spoilage_risk": item["spoilage_risk"],
                    "urgency": urgency,
                    "current_stock": item["current_stock"],
                    "days_of_cover": item["days_of_cover"],
                    "suggested_order_qty": item["suggested_order_qty"],
                    "risk_reason": risk_reason,
                    "reorder_reason": reorder_reason,
                }
            )

        method_desc = (
            "7-Day Moving Average Fallback (insufficient history for permutation importance)"
            if latest["algorithm"] == "MovingAverageFallback"
            else "Chronological Permutation Importance + Baseline-Perturbation Attribution"
        )

        return {
            "available": True,
            "run_id": latest["id"],
            "model_version": latest["model_version"],
            "algorithm": latest["algorithm"],
            "horizon_days": latest["horizon_days"],
            "is_demo": bool(latest["is_demo"]),
            "explanation_method": method_desc,
            "metrics": json.loads(latest["metrics_json"]),
            "decision_insights": insights,
            **enriched,
        }


def get_product_explainability(product_id: int) -> dict:
    with get_db() as conn:
        prod = conn.execute(
            """
            SELECT p.id, p.sku, p.name, p.selling_price, p.unit_cost, p.current_stock,
                   p.lead_time_days, p.shelf_life_days, p.min_order_qty,
                   c.name AS category_name, c.perishability_tier
            FROM products p
            JOIN categories c ON p.category_id = c.id
            WHERE p.id = ?
            """,
            (product_id,),
        ).fetchone()
        if not prod:
            raise ApiError("NOT_FOUND", f"Product {product_id} not found", 404)
        prod_dict = dict(prod)

        latest = conn.execute(
            "SELECT id, model_version, algorithm, is_demo FROM forecast_runs ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if not latest:
            return {"available": False, "product": prod_dict, "message": "No trained forecast run found."}

        preds = conn.execute(
            """
            SELECT target_date, predicted_qty, lower_bound, upper_bound, explanation_json
            FROM forecast_predictions
            WHERE run_id = ? AND product_id = ?
            ORDER BY target_date ASC
            """,
            (latest["id"], product_id),
        ).fetchall()

        if not preds:
            return {"available": False, "product": prod_dict, "message": "No predictions found for this product."}

        # Recent 7-day & 30-day actual demand from sales_records
        recent_sales = conn.execute(
            """
            SELECT sale_date, SUM(quantity_sold) AS qty
            FROM sales_records
            WHERE product_id = ?
            GROUP BY sale_date
            ORDER BY sale_date DESC
            LIMIT 30
            """,
            (product_id,),
        ).fetchall()
        qty_list = [float(r["qty"]) for r in recent_sales]
        recent_7d_avg = round(sum(qty_list[:7]) / len(qty_list[:7]), 2) if qty_list else 0.0
        recent_30d_avg = round(sum(qty_list) / len(qty_list), 2) if qty_list else 0.0

        # Aggregate average bucket contributions across the forecast horizon
        bucket_sums: dict[str, float] = {}
        baseline_total = 0.0
        predicted_total = 0.0
        daily_details = []
        is_fallback = False

        for row in preds:
            exp = json.loads(row["explanation_json"])
            if exp.get("is_fallback"):
                is_fallback = True
            baseline_total += float(exp.get("baseline_qty", 0.0))
            predicted_total += float(row["predicted_qty"])
            for b in exp.get("buckets", []):
                bucket_sums[b["bucket"]] = bucket_sums.get(b["bucket"], 0.0) + float(b["impact"])
            daily_details.append(
                {
                    "target_date": row["target_date"],
                    "predicted_qty": row["predicted_qty"],
                    "explanation": exp,
                }
            )

        n = len(preds)
        avg_predicted_daily = round(predicted_total / n, 2)
        avg_baseline_daily = round(baseline_total / n, 2)
        avg_buckets = sorted(
            [{"bucket": k, "avg_daily_impact": round(v / n, 2)} for k, v in bucket_sums.items()],
            key=lambda x: abs(x["avg_daily_impact"]),
            reverse=True,
        )

        # Demand tier & recent-vs-predicted delta
        demand_delta = round(avg_predicted_daily - recent_7d_avg, 2)
        demand_delta_pct = round((demand_delta / recent_7d_avg * 100.0), 1) if recent_7d_avg > 0 else 0.0
        if avg_predicted_daily >= 20:
            demand_tier = "HIGH"
        elif avg_predicted_daily >= 10:
            demand_tier = "MEDIUM"
        else:
            demand_tier = "LOW"

        top_driver = avg_buckets[0]["bucket"] if avg_buckets else "Recent Sales Momentum"
        if is_fallback:
            forecast_narrative = (
                f"Predicted demand is {demand_tier} ({avg_predicted_daily} units/day) using the sparse-history fallback "
                f"(recorded sales days: {len(qty_list)}; recent 7-day avg: {recent_7d_avg} units/day)."
            )
        else:
            direction = "above" if demand_delta >= 0 else "below"
            forecast_narrative = (
                f"Predicted demand is {demand_tier} at {avg_predicted_daily} units/day "
                f"({abs(demand_delta)} units/day {direction} the recent 7-day average of {recent_7d_avg} units/day). "
                f"Primary model driver: {top_driver}."
            )

        # Stockout Risk & Reorder Calculation breakdown (consistent with Phase 5)
        rec = conn.execute(
            "SELECT * FROM inventory_recommendations WHERE run_id = ? AND product_id = ?",
            (latest["id"], product_id),
        ).fetchone()

        risk_explanation = None
        reorder_explanation = None
        if rec:
            rec_d = dict(rec)
            lead_time = int(prod_dict["lead_time_days"])
            lead_time_demand = round(sum(float(p["predicted_qty"]) for p in preds[: min(lead_time, n)]), 2)
            if lead_time > n:
                lead_time_demand = round(lead_time_demand + avg_predicted_daily * (lead_time - n), 2)

            risk_reason, reorder_reason, urgency = _build_risk_and_reorder_reasons(
                current_stock=rec_d["current_stock"],
                days_of_cover=rec_d["days_of_cover"],
                lead_time=lead_time,
                shelf_life=int(prod_dict["shelf_life_days"]),
                rop=rec_d["reorder_point"],
                safety_stock=rec_d["safety_stock"],
                suggested_qty=rec_d["suggested_order_qty"],
                moq=int(prod_dict["min_order_qty"]),
                stockout_risk=rec_d["stockout_risk"],
            )
            risk_explanation = {
                "stockout_risk": rec_d["stockout_risk"],
                "spoilage_risk": rec_d["spoilage_risk"],
                "urgency": urgency,
                "current_stock": rec_d["current_stock"],
                "days_of_cover": rec_d["days_of_cover"],
                "lead_time_days": lead_time,
                "forecasted_demand_horizon": rec_d["forecasted_demand_horizon"],
                "reason": risk_reason,
            }
            reorder_explanation = {
                "suggested_order_qty": rec_d["suggested_order_qty"],
                "estimated_order_cost": rec_d["estimated_order_cost"],
                "lead_time_demand": lead_time_demand,
                "safety_stock": rec_d["safety_stock"],
                "reorder_point": rec_d["reorder_point"],
                "current_stock": rec_d["current_stock"],
                "min_order_qty": prod_dict["min_order_qty"],
                "reason": reorder_reason,
            }

        return {
            "available": True,
            "is_demo": bool(latest["is_demo"]),
            "product": prod_dict,
            "model_version": latest["model_version"],
            "algorithm": latest["algorithm"],
            "horizon_days": n,
            "is_fallback": is_fallback,
            "recorded_sales_days": len(qty_list),
            "recent_7d_avg": recent_7d_avg,
            "recent_30d_avg": recent_30d_avg,
            "avg_baseline_daily": avg_baseline_daily,
            "avg_predicted_daily": avg_predicted_daily,
            "demand_delta": demand_delta,
            "demand_delta_pct": demand_delta_pct,
            "demand_tier": demand_tier,
            "forecast_narrative": forecast_narrative,
            "avg_buckets": avg_buckets,
            "next_day_explanation": daily_details[0]["explanation"],
            "risk_explanation": risk_explanation,
            "reorder_explanation": reorder_explanation,
            "daily_details": daily_details,
        }
