import math
from datetime import date, timedelta
import numpy as np
import pandas as pd

FEATURE_COLUMNS = [
    "day_of_week",
    "is_weekend",
    "day_of_month",
    "month",
    "sin_dow",
    "cos_dow",
    "lag_1",
    "lag_7",
    "lag_14",
    "rolling_mean_7",
    "rolling_std_7",
    "rolling_mean_28",
    "unit_price",
    "price_ratio_vs_30d",
    "promo_active",
    "discount_pct",
    "category_id",
    "shelf_life_days",
    "perishability_code",
]

PERISHABILITY_MAP = {
    "PERISHABLE": 2,
    "SEMI_PERISHABLE": 1,
    "STABLE": 0,
}

FEATURE_BUCKET_MAP = {
    "lag_1": "Recent Sales Momentum",
    "lag_7": "Recent Sales Momentum",
    "lag_14": "Recent Sales Momentum",
    "rolling_mean_7": "Recent Sales Momentum",
    "rolling_std_7": "Recent Sales Momentum",
    "rolling_mean_28": "Recent Sales Momentum",
    "day_of_week": "Day-of-Week & Seasonality",
    "is_weekend": "Day-of-Week & Seasonality",
    "day_of_month": "Day-of-Week & Seasonality",
    "month": "Day-of-Week & Seasonality",
    "sin_dow": "Day-of-Week & Seasonality",
    "cos_dow": "Day-of-Week & Seasonality",
    "promo_active": "Promotions & Discounts",
    "discount_pct": "Promotions & Discounts",
    "unit_price": "Pricing Effect",
    "price_ratio_vs_30d": "Pricing Effect",
    "category_id": "Category & Shelf-Life Profile",
    "shelf_life_days": "Category & Shelf-Life Profile",
    "perishability_code": "Category & Shelf-Life Profile",
}


def densify_sales_dataframe(products_df: pd.DataFrame, sales_df: pd.DataFrame) -> pd.DataFrame:
    """Create a complete daily grid per active product with leak-free lag and rolling features."""
    if products_df.empty or sales_df.empty:
        return pd.DataFrame()

    sales_df = sales_df.copy()
    sales_df["sale_date"] = pd.to_datetime(sales_df["sale_date"])

    # Aggregate in case multiple sales rows exist for same (product_id, sale_date)
    daily = (
        sales_df.groupby(["product_id", "sale_date"], as_index=False)
        .agg(
            quantity_sold=("quantity_sold", "sum"),
            unit_price=("unit_price", "mean"),
            promo_active=("promo_active", "max"),
            discount_pct=("discount_pct", "max"),
        )
    )

    min_date = daily["sale_date"].min()
    max_date = daily["sale_date"].max()
    all_dates = pd.date_range(min_date, max_date, freq="D")

    frames = []
    for _, prod in products_df.iterrows():
        pid = int(prod["id"])
        p_sales = daily[daily["product_id"] == pid].set_index("sale_date").reindex(all_dates)
        p_sales.index.name = "sale_date"
        p_sales = p_sales.reset_index()

        p_sales["product_id"] = pid
        p_sales["quantity_sold"] = p_sales["quantity_sold"].fillna(0.0)
        p_sales["unit_price"] = p_sales["unit_price"].ffill().bfill().fillna(float(prod["selling_price"]))
        p_sales["promo_active"] = p_sales["promo_active"].fillna(0).astype(int)
        p_sales["discount_pct"] = p_sales["discount_pct"].fillna(0.0)
        p_sales["category_id"] = int(prod["category_id"])
        p_sales["shelf_life_days"] = int(prod["shelf_life_days"])
        p_sales["perishability_code"] = PERISHABILITY_MAP.get(prod["perishability_tier"], 0)
        p_sales["base_selling_price"] = float(prod["selling_price"])

        # Calendar features
        p_sales["day_of_week"] = p_sales["sale_date"].dt.dayofweek
        p_sales["is_weekend"] = (p_sales["day_of_week"] >= 4).astype(int)
        p_sales["day_of_month"] = p_sales["sale_date"].dt.day
        p_sales["month"] = p_sales["sale_date"].dt.month
        p_sales["sin_dow"] = np.sin(2.0 * math.pi * p_sales["day_of_week"] / 7.0)
        p_sales["cos_dow"] = np.cos(2.0 * math.pi * p_sales["day_of_week"] / 7.0)

        # Leak-free shifted lags & rolling stats
        shifted = p_sales["quantity_sold"].shift(1)
        p_sales["lag_1"] = shifted
        p_sales["lag_7"] = p_sales["quantity_sold"].shift(7)
        p_sales["lag_14"] = p_sales["quantity_sold"].shift(14)
        p_sales["rolling_mean_7"] = shifted.rolling(7, min_periods=1).mean()
        p_sales["rolling_std_7"] = shifted.rolling(7, min_periods=1).std().fillna(0.0)
        p_sales["rolling_mean_28"] = shifted.rolling(28, min_periods=1).mean()

        rolling_price_30 = p_sales["unit_price"].shift(1).rolling(30, min_periods=1).mean()
        rolling_price_30 = rolling_price_30.fillna(p_sales["base_selling_price"]).replace(0.0, 1.0)
        p_sales["price_ratio_vs_30d"] = p_sales["unit_price"] / rolling_price_30

        frames.append(p_sales)

    full = pd.concat(frames, ignore_index=True)
    full = full.sort_values(["sale_date", "product_id"]).reset_index(drop=True)
    return full


def build_future_feature_row(
    target_date: date,
    history_qty: list[float],
    unit_price: float,
    rolling_price_30d: float,
    promo_active: int,
    discount_pct: float,
    category_id: int,
    shelf_life_days: int,
    perishability_tier: str,
) -> dict:
    """Build a single feature dict for recursive multi-step forecasting."""
    dow = target_date.weekday()
    n = len(history_qty)
    lag_1 = history_qty[-1] if n >= 1 else 0.0
    lag_7 = history_qty[-7] if n >= 7 else lag_1
    lag_14 = history_qty[-14] if n >= 14 else lag_7
    last_7 = history_qty[-7:] if n >= 1 else [0.0]
    last_28 = history_qty[-28:] if n >= 1 else [0.0]

    denom = rolling_price_30d if rolling_price_30d > 0 else max(unit_price, 1.0)
    return {
        "day_of_week": dow,
        "is_weekend": 1 if dow >= 4 else 0,
        "day_of_month": target_date.day,
        "month": target_date.month,
        "sin_dow": math.sin(2.0 * math.pi * dow / 7.0),
        "cos_dow": math.cos(2.0 * math.pi * dow / 7.0),
        "lag_1": float(lag_1),
        "lag_7": float(lag_7),
        "lag_14": float(lag_14),
        "rolling_mean_7": float(np.mean(last_7)),
        "rolling_std_7": float(np.std(last_7, ddof=1)) if len(last_7) > 1 else 0.0,
        "rolling_mean_28": float(np.mean(last_28)),
        "unit_price": float(unit_price),
        "price_ratio_vs_30d": float(unit_price / denom),
        "promo_active": int(promo_active),
        "discount_pct": float(discount_pct),
        "category_id": int(category_id),
        "shelf_life_days": int(shelf_life_days),
        "perishability_code": PERISHABILITY_MAP.get(perishability_tier, 0),
    }
