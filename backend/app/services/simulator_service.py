from datetime import date, timedelta
import numpy as np
import pandas as pd
from flask import current_app

from app.db.connection import get_db
from app.errors import ApiError
from app.ml.forecaster import forecast_product_horizon
from app.ml.model_store import load_model_bundle
from app.services.inventory_service import compute_sku_inventory_metrics


def _simulate_stock_trajectory(starting_stock: int, daily_qty: list[float], shelf_life_days: int) -> dict:
    stock = float(starting_stock)
    trajectory = []
    stockout_day = None
    for idx, q in enumerate(daily_qty, start=1):
        stock_after = max(0.0, stock - q)
        if stock_after <= 0.0 and stockout_day is None:
            stockout_day = idx
        trajectory.append(round(stock_after, 1))
        stock = stock_after

    horizon_demand = sum(daily_qty)
    avg_daily = horizon_demand / max(len(daily_qty), 1)
    shelf_capacity = avg_daily * max(1, shelf_life_days)
    estimated_waste_units = max(0.0, round(starting_stock - shelf_capacity, 1))
    return {
        "stock_trajectory": trajectory,
        "stockout_day": stockout_day,
        "estimated_waste_units": estimated_waste_units,
    }


def _pct_change(new_val: float, base_val: float) -> float:
    if abs(base_val) <= 1e-6:
        return 0.0
    return round(((new_val - base_val) / base_val) * 100.0, 1)


def run_what_if_simulation(params: dict) -> dict:
    try:
        product_id = int(params.get("product_id") or 0)
        horizon_days = int(params.get("horizon_days") or 14)
        price_change_pct = float(params.get("price_change_pct") or 0.0)
        promo_active = 1 if params.get("promo_active") else 0
        discount_pct = float(params.get("discount_pct") if params.get("discount_pct") is not None else (15.0 if promo_active else 0.0))
        demand_shock_pct = float(params.get("demand_shock_pct") or 0.0)
        lead_time_override = params.get("lead_time_days")
        starting_stock_override = params.get("starting_stock")
        if lead_time_override not in (None, ""):
            lead_time_override = int(lead_time_override)
        else:
            lead_time_override = None
        if starting_stock_override not in (None, ""):
            starting_stock_override = int(starting_stock_override)
        else:
            starting_stock_override = None
    except (TypeError, ValueError) as exc:
        raise ApiError("VALIDATION_ERROR", f"Invalid numeric parameter: {exc}", 400) from exc

    if product_id <= 0:
        raise ApiError("VALIDATION_ERROR", "product_id must be a positive integer", 400)
    if horizon_days < 1 or horizon_days > 30:
        raise ApiError("VALIDATION_ERROR", "horizon_days must be between 1 and 30", 400)
    if price_change_pct < -90 or price_change_pct > 200:
        raise ApiError("VALIDATION_ERROR", "price_change_pct must be between -90 and 200", 400)
    if discount_pct < 0 or discount_pct > 95:
        raise ApiError("VALIDATION_ERROR", "discount_pct must be between 0 and 95", 400)
    if demand_shock_pct < -90 or demand_shock_pct > 300:
        raise ApiError("VALIDATION_ERROR", "demand_shock_pct must be between -90 and 300", 400)
    if lead_time_override is not None and lead_time_override < 1:
        raise ApiError("VALIDATION_ERROR", "lead_time_days must be >= 1", 400)
    if starting_stock_override is not None and starting_stock_override < 0:
        raise ApiError("VALIDATION_ERROR", "starting_stock must be >= 0", 400)

    bundle = load_model_bundle(current_app.config["ML_ARTIFACTS_PATH"])
    if not bundle:
        raise ApiError("MODEL_NOT_TRAINED", "Train the AI forecasting model first before running simulations.", 400)

    with get_db() as conn:
        prod = conn.execute(
            """
            SELECT p.*, c.name AS category_name, c.perishability_tier
            FROM products p
            JOIN categories c ON p.category_id = c.id
            WHERE p.id = ? AND p.is_active = 1
            """,
            (product_id,),
        ).fetchone()
        if not prod:
            raise ApiError("NOT_FOUND", f"Product {product_id} not found", 404)
        prod_dict = dict(prod)

        sales_rows = conn.execute(
            """
            SELECT sale_date, quantity_sold, unit_price, promo_active, discount_pct
            FROM sales_records
            WHERE product_id = ?
            ORDER BY sale_date ASC
            """,
            (product_id,),
        ).fetchall()
        sales_df = pd.DataFrame([dict(r) for r in sales_rows])

    recorded_days = int(len(sales_df))
    distinct_prices = int(sales_df["unit_price"].nunique()) if not sales_df.empty else 0
    has_price_response_data = recorded_days >= 20 and distinct_prices >= 2 and bundle.get("point_model") is not None

    max_sale_date = pd.to_datetime(sales_df["sale_date"]).max().date() if not sales_df.empty else date.today()
    start_date = max(date.today(), max_sale_date + timedelta(days=1))
    cat_avg = float(sales_df["quantity_sold"].mean()) if not sales_df.empty else 10.0
    daily_std = float(sales_df["quantity_sold"].tail(30).std(ddof=1)) if len(sales_df) > 1 else bundle["residual_std"]
    if np.isnan(daily_std):
        daily_std = bundle["residual_std"]

    # Baseline forecast (non-destructive)
    baseline_preds = forecast_product_horizon(
        bundle=bundle,
        product=prod_dict,
        product_sales_df=sales_df,
        category_daily_avg=cat_avg,
        start_date=start_date,
        horizon_days=horizon_days,
    )

    base_price = float(prod_dict["selling_price"])
    sim_price = round(base_price * (1.0 + price_change_pct / 100.0), 2)
    effective_sim_price = round(sim_price * (1.0 - discount_pct / 100.0), 2) if (promo_active and discount_pct > 0) else sim_price

    demand_mult = max(0.1, 1.0 + demand_shock_pct / 100.0)
    if not has_price_response_data and price_change_pct != 0.0:
        # Transparent assumption-based unit elasticity (-0.8) when historical price variation is insufficient
        assumption_elasticity = max(0.2, 1.0 - 0.8 * (price_change_pct / 100.0))
        demand_mult *= assumption_elasticity

    sim_preds = forecast_product_horizon(
        bundle=bundle,
        product=prod_dict,
        product_sales_df=sales_df,
        category_daily_avg=cat_avg,
        start_date=start_date,
        horizon_days=horizon_days,
        price_override=effective_sim_price,
        promo_override=promo_active,
        discount_override=discount_pct if promo_active else 0.0,
        demand_multiplier=demand_mult,
    )

    sim_prod = dict(prod_dict)
    if lead_time_override is not None:
        sim_prod["lead_time_days"] = lead_time_override
    if starting_stock_override is not None:
        sim_prod["current_stock"] = starting_stock_override

    base_qtys = [p["predicted_qty"] for p in baseline_preds]
    sim_qtys = [p["predicted_qty"] for p in sim_preds]

    base_inv = compute_sku_inventory_metrics(prod_dict, base_qtys, daily_std)
    sim_inv = compute_sku_inventory_metrics(sim_prod, sim_qtys, daily_std)

    base_traj = _simulate_stock_trajectory(prod_dict["current_stock"], base_qtys, prod_dict["shelf_life_days"])
    sim_traj = _simulate_stock_trajectory(sim_prod["current_stock"], sim_qtys, sim_prod["shelf_life_days"])

    unit_cost = float(prod_dict["unit_cost"])
    base_units = round(sum(base_qtys), 1)
    sim_units = round(sum(sim_qtys), 1)
    base_rev = round(sum(base_qtys) * base_price, 2)
    sim_rev = round(sum(sim_qtys) * effective_sim_price, 2)
    base_profit = round(sum(base_qtys) * (base_price - unit_cost), 2)
    sim_profit = round(sum(sim_qtys) * (effective_sim_price - unit_cost), 2)

    daily_comparison = [
        {
            "date": baseline_preds[i]["target_date"],
            "baseline_qty": baseline_preds[i]["predicted_qty"],
            "simulated_qty": sim_preds[i]["predicted_qty"],
            "baseline_stock": base_traj["stock_trajectory"][i],
            "simulated_stock": sim_traj["stock_trajectory"][i],
        }
        for i in range(horizon_days)
    ]

    assumptions = [
        (
            f"Price response is estimated from {recorded_days} recorded sales days across {distinct_prices} historical price points using the trained {bundle['algorithm']}."
            if has_price_response_data
            else f"Assumption-based estimate: insufficient historical price variation ({recorded_days} days, {distinct_prices} distinct price(s)); price changes use a -0.8 assumed elasticity."
        ),
        "Promotions apply the selected discount uniformly across the simulation horizon without modeling competitor responses.",
        "Hypothetical estimates are for planning only and are not guaranteed outcomes. No product prices, inventory, or sales records were modified.",
    ]

    return {
        "product": prod_dict,
        "historical_summary": {
            "recorded_days": recorded_days,
            "avg_daily_sales": round(cat_avg, 2) if not sales_df.empty else 0.0,
            "distinct_prices": distinct_prices,
        },
        "elasticity_mode": "MODEL_LEARNED" if has_price_response_data else "ASSUMPTION_BASED",
        "is_assumption_based": not has_price_response_data,
        "assumptions": assumptions,
        "parameters": {
            "horizon_days": horizon_days,
            "price_change_pct": price_change_pct,
            "effective_sim_price": effective_sim_price,
            "promo_active": bool(promo_active),
            "discount_pct": discount_pct if promo_active else 0.0,
            "demand_shock_pct": demand_shock_pct,
            "lead_time_days": sim_prod["lead_time_days"],
            "starting_stock": sim_prod["current_stock"],
        },
        "baseline_summary": {
            "total_units": base_units,
            "projected_revenue": base_rev,
            "projected_profit": base_profit,
            "stockout_day": base_traj["stockout_day"],
            "estimated_waste_units": base_traj["estimated_waste_units"],
            "suggested_order_qty": base_inv["suggested_order_qty"],
            "stockout_risk": base_inv["stockout_risk"],
        },
        "simulated_summary": {
            "total_units": sim_units,
            "projected_revenue": sim_rev,
            "projected_profit": sim_profit,
            "stockout_day": sim_traj["stockout_day"],
            "estimated_waste_units": sim_traj["estimated_waste_units"],
            "suggested_order_qty": sim_inv["suggested_order_qty"],
            "stockout_risk": sim_inv["stockout_risk"],
        },
        "deltas": {
            "units_change_pct": _pct_change(sim_units, base_units),
            "revenue_change_pct": _pct_change(sim_rev, base_rev),
            "profit_change_pct": _pct_change(sim_profit, base_profit),
        },
        "daily_comparison": daily_comparison,
    }
