import pandas as pd
from app.ml.features import FEATURE_BUCKET_MAP, FEATURE_COLUMNS


def compute_local_explanation(
    point_model,
    feature_row: dict,
    baseline_price: float,
    predicted_qty: float,
) -> dict:
    """
    Compute local feature-bucket attributions by perturbing each retail bucket
    from a neutral reference state (no promo, baseline price, Tuesday non-weekend).
    """
    neutral = dict(feature_row)
    neutral["promo_active"] = 0
    neutral["discount_pct"] = 0.0
    neutral["unit_price"] = float(baseline_price)
    neutral["price_ratio_vs_30d"] = 1.0
    neutral["day_of_week"] = 1  # Tuesday
    neutral["is_weekend"] = 0
    neutral["sin_dow"] = 0.7818
    neutral["cos_dow"] = 0.6235

    bucket_groups = {
        "Day-of-Week & Seasonality": ["day_of_week", "is_weekend", "day_of_month", "month", "sin_dow", "cos_dow"],
        "Promotions & Discounts": ["promo_active", "discount_pct"],
        "Pricing Effect": ["unit_price", "price_ratio_vs_30d"],
    }

    rows_to_predict = [neutral]
    bucket_names = list(bucket_groups.keys())
    for cols in bucket_groups.values():
        perturbed = dict(neutral)
        for c in cols:
            perturbed[c] = feature_row[c]
        rows_to_predict.append(perturbed)

    preds = point_model.predict(pd.DataFrame(rows_to_predict)[FEATURE_COLUMNS])
    baseline_pred = float(max(0.0, preds[0]))

    bucket_impacts = {}
    for idx, bucket_name in enumerate(bucket_names, start=1):
        p_val = float(max(0.0, preds[idx]))
        bucket_impacts[bucket_name] = p_val - baseline_pred

    # Remaining difference attributed to Recent Sales Momentum & Category Baseline
    explained_delta = sum(bucket_impacts.values())
    total_delta = predicted_qty - baseline_pred
    momentum_adj = total_delta - explained_delta
    bucket_impacts["Recent Sales Momentum"] = round(momentum_adj, 2)

    buckets_list = [
        {"bucket": k, "impact": round(v, 2)}
        for k, v in bucket_impacts.items()
    ]
    buckets_list.sort(key=lambda x: abs(x["impact"]), reverse=True)

    summary = []
    for item in buckets_list:
        imp = item["impact"]
        if abs(imp) >= 0.3:
            sign = "+" if imp > 0 else ""
            summary.append(f"{item['bucket']}: {sign}{imp:.1f} units/day vs baseline")
    if not summary:
        summary.append("Demand closely aligns with SKU's 30-day baseline")

    return {
        "baseline_qty": round(baseline_pred, 2),
        "predicted_qty": round(predicted_qty, 2),
        "buckets": buckets_list,
        "summary": summary,
    }


def enrich_global_importances(raw_importances: list[dict]) -> dict:
    """Group per-feature permutation importances into retail buckets + top features."""
    bucket_totals: dict[str, float] = {}
    for item in raw_importances:
        b = FEATURE_BUCKET_MAP.get(item["feature"], "Other")
        bucket_totals[b] = bucket_totals.get(b, 0.0) + float(item["importance"])

    bucket_summary = sorted(
        [{"bucket": k, "importance": round(v, 4)} for k, v in bucket_totals.items()],
        key=lambda x: x["importance"],
        reverse=True,
    )
    return {
        "top_features": raw_importances[:8],
        "bucket_importances": bucket_summary,
    }
