from datetime import date, timedelta
import numpy as np
import pandas as pd

from app.ml.features import FEATURE_COLUMNS, build_future_feature_row
from app.ml.explainer import compute_local_explanation


def forecast_product_horizon(
    bundle: dict,
    product: dict,
    product_sales_df: pd.DataFrame,
    category_daily_avg: float,
    start_date: date,
    horizon_days: int = 14,
    price_override: float | None = None,
    promo_override: int | None = None,
    discount_override: float | None = None,
    demand_multiplier: float = 1.0,
) -> list[dict]:
    """
    Generate recursive multi-step daily forecasts + P10/P90 bounds + local XAI drivers for one SKU.
    Falls back to category/SKU moving average if SKU has < 14 days of history or model is fallback.
    """
    if product_sales_df.empty:
        history_qty = [max(1.0, category_daily_avg)] * 14
        rolling_price_30d = float(product["selling_price"])
        has_sufficient_history = False
    else:
        ps = product_sales_df.sort_values("sale_date")
        history_qty = ps["quantity_sold"].astype(float).tolist()
        rolling_price_30d = float(ps["unit_price"].tail(30).mean())
        has_sufficient_history = len(history_qty) >= 14

    unit_price = float(price_override if price_override is not None else product["selling_price"])
    promo_active = int(promo_override if promo_override is not None else 0)
    discount_pct = float(discount_override if discount_override is not None else 0.0)
    if promo_active and discount_pct > 0 and price_override is None:
        unit_price = round(unit_price * (1.0 - discount_pct / 100.0), 2)

    point_model = bundle.get("point_model")
    lower_model = bundle.get("lower_model")
    upper_model = bundle.get("upper_model")
    residual_std = float(bundle.get("residual_std", 2.0))

    predictions = []
    working_history = list(history_qty)

    for step in range(horizon_days):
        target_d = start_date + timedelta(days=step)
        feat_dict = build_future_feature_row(
            target_date=target_d,
            history_qty=working_history,
            unit_price=unit_price,
            rolling_price_30d=rolling_price_30d,
            promo_active=promo_active,
            discount_pct=discount_pct,
            category_id=int(product["category_id"]),
            shelf_life_days=int(product["shelf_life_days"]),
            perishability_tier=str(product.get("perishability_tier", "STABLE")),
        )

        if point_model is not None and has_sufficient_history:
            X_row = pd.DataFrame([feat_dict])[FEATURE_COLUMNS]
            pred = float(max(0.0, point_model.predict(X_row)[0])) * demand_multiplier
            low = (
                float(max(0.0, lower_model.predict(X_row)[0])) * demand_multiplier
                if lower_model is not None
                else max(0.0, pred - 1.28 * residual_std)
            )
            high = (
                float(max(0.0, upper_model.predict(X_row)[0])) * demand_multiplier
                if upper_model is not None
                else pred + 1.28 * residual_std
            )
            explanation = compute_local_explanation(
                point_model=point_model,
                feature_row=feat_dict,
                baseline_price=rolling_price_30d,
                predicted_qty=pred,
            )
            explanation["is_fallback"] = False
            explanation["limited_reliability"] = False
            explanation["forecast_method"] = "HistGradientBoostingRegressor"
        else:
            # Cold-start / small-data fallback: do not fabricate confidence intervals
            base_avg = float(np.mean(working_history[-7:])) if working_history else max(1.0, category_daily_avg)
            weekend_factor = 1.2 if target_d.weekday() >= 4 else 0.95
            promo_factor = 1.0 + (discount_pct / 100.0) * 1.5 if promo_active else 1.0
            pred = max(0.0, base_avg * weekend_factor * promo_factor * demand_multiplier)
            low = pred
            high = pred
            explanation = {
                "baseline_qty": round(base_avg, 2),
                "predicted_qty": round(pred, 2),
                "is_fallback": True,
                "limited_reliability": True,
                "forecast_method": "CategoryMovingAverageFallback",
                "buckets": [
                    {"bucket": "Recent Sales Momentum", "impact": round(base_avg, 2)},
                    {"bucket": "Day-of-Week & Seasonality", "impact": round(base_avg * (weekend_factor - 1.0), 2)},
                ],
                "summary": [
                    "Limited reliability: sparse SKU history (< 14 days). Using category/recent moving-average fallback; confidence intervals omitted."
                ],
            }

        low = min(low, pred)
        high = max(high, pred)

        predictions.append(
            {
                "target_date": target_d.isoformat(),
                "predicted_qty": round(pred, 2),
                "lower_bound": round(low, 2),
                "upper_bound": round(high, 2),
                "explanation": explanation,
            }
        )
        working_history.append(pred)

    return predictions
