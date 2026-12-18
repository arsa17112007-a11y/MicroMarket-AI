from datetime import datetime, timezone
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.inspection import permutation_importance
from sklearn.metrics import mean_absolute_error, root_mean_squared_error

from app.ml.features import FEATURE_COLUMNS, densify_sales_dataframe
from app.ml.model_store import save_model_bundle


def _wmape(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    denom = float(np.sum(np.abs(y_true)))
    if denom <= 1e-9:
        return 0.0
    return float(np.sum(np.abs(y_true - y_pred)) / denom * 100.0)


def train_demand_model(
    products_df: pd.DataFrame,
    sales_df: pd.DataFrame,
    artifacts_dir: str,
    val_days: int = 14,
) -> dict:
    """
    Train a global pooled HistGradientBoostingRegressor with chronological holdout validation,
    7-day moving average baseline comparison, quantile interval models, and permutation importances.
    """
    grid = densify_sales_dataframe(products_df, sales_df)
    if grid.empty:
        raise ValueError("Cannot train model: no sales history available.")

    # Drop initial warmup rows where lag_1 is NaN
    trainable = grid.dropna(subset=["lag_1"]).copy()
    trainable["lag_7"] = trainable["lag_7"].fillna(trainable["rolling_mean_7"])
    trainable["lag_14"] = trainable["lag_14"].fillna(trainable["rolling_mean_28"])

    unique_dates = sorted(trainable["sale_date"].unique())
    use_fallback = len(trainable) < 40 or len(unique_dates) <= val_days + 7

    if use_fallback:
        # Reliable fallback when dataset is too small for HGBR + chronological split
        split_idx = max(1, int(len(unique_dates) * 0.8))
        val_start = unique_dates[split_idx] if split_idx < len(unique_dates) else unique_dates[-1]
        val_df = trainable[trainable["sale_date"] >= val_start]
        y_val = val_df["quantity_sold"].to_numpy()
        y_base = val_df["rolling_mean_7"].to_numpy()
        mae = float(mean_absolute_error(y_val, y_base)) if len(y_val) else 0.0
        rmse = float(root_mean_squared_error(y_val, y_base)) if len(y_val) else 0.0
        wmape = _wmape(y_val, y_base) if len(y_val) else 0.0

        bundle = {
            "model_version": datetime.now(timezone.utc).strftime("v%Y%m%d%H%M%S"),
            "algorithm": "MovingAverageFallback",
            "point_model": None,
            "lower_model": None,
            "upper_model": None,
            "residual_std": float(np.std(y_val - y_base)) if len(y_val) > 1 else 2.0,
            "feature_columns": FEATURE_COLUMNS,
        }
        save_model_bundle(artifacts_dir, bundle)
        return {
            "bundle": bundle,
            "train_start_date": str(pd.Timestamp(unique_dates[0]).date()),
            "train_end_date": str(pd.Timestamp(unique_dates[-1]).date()),
            "metrics": {
                "mae": round(mae, 3),
                "rmse": round(rmse, 3),
                "wmape": round(wmape, 2),
                "baseline_mae": round(mae, 3),
                "baseline_wmape": round(wmape, 2),
                "mae_improvement_pct": 0.0,
                "model_beat_baseline": False,
                "evaluation_note": "Insufficient history for HistGradientBoostingRegressor; using 7-day moving average fallback.",
                "validation_rows": int(len(val_df)),
            },
            "feature_importances": [
                {"feature": "rolling_mean_7", "importance": 1.0, "bucket": "Recent Sales Momentum"}
            ],
        }

    cutoff_date = unique_dates[-val_days]
    train_df = trainable[trainable["sale_date"] < cutoff_date]
    val_df = trainable[trainable["sale_date"] >= cutoff_date]

    X_train = train_df[FEATURE_COLUMNS]
    y_train = train_df["quantity_sold"].to_numpy()
    X_val = val_df[FEATURE_COLUMNS]
    y_val = val_df["quantity_sold"].to_numpy()

    categorical_mask = [col == "category_id" for col in FEATURE_COLUMNS]

    point_model = HistGradientBoostingRegressor(
        max_iter=200,
        learning_rate=0.06,
        max_depth=6,
        min_samples_leaf=10,
        categorical_features=categorical_mask,
        random_state=42,
    )
    point_model.fit(X_train, y_train)
    val_pred = np.clip(point_model.predict(X_val), 0.0, None)

    mae = float(mean_absolute_error(y_val, val_pred))
    rmse = float(root_mean_squared_error(y_val, val_pred))
    wmape = _wmape(y_val, val_pred)

    # Chronological baseline: 7-day moving average
    baseline_pred = np.clip(val_df["rolling_mean_7"].to_numpy(), 0.0, None)
    baseline_mae = float(mean_absolute_error(y_val, baseline_pred))
    baseline_wmape = _wmape(y_val, baseline_pred)
    improvement_pct = ((baseline_mae - mae) / baseline_mae * 100.0) if baseline_mae > 1e-6 else 0.0

    # Permutation importance on chronological validation fold
    perm = permutation_importance(
        point_model, X_val, y_val, n_repeats=5, random_state=42, scoring="neg_mean_absolute_error"
    )
    raw_imp = np.maximum(perm.importances_mean, 0.0)
    total_imp = float(np.sum(raw_imp)) or 1.0
    feature_importances = sorted(
        [
            {"feature": col, "importance": round(float(val / total_imp), 4)}
            for col, val in zip(FEATURE_COLUMNS, raw_imp)
        ],
        key=lambda x: x["importance"],
        reverse=True,
    )

    # Retrain on 100% of data for forward forecasting + quantile models
    X_all = trainable[FEATURE_COLUMNS]
    y_all = trainable["quantity_sold"].to_numpy()

    final_point_model = HistGradientBoostingRegressor(
        max_iter=200,
        learning_rate=0.06,
        max_depth=6,
        min_samples_leaf=10,
        categorical_features=categorical_mask,
        random_state=42,
    )
    final_point_model.fit(X_all, y_all)

    lower_model = HistGradientBoostingRegressor(
        loss="quantile",
        quantile=0.1,
        max_iter=150,
        learning_rate=0.06,
        max_depth=5,
        categorical_features=categorical_mask,
        random_state=42,
    )
    lower_model.fit(X_all, y_all)

    upper_model = HistGradientBoostingRegressor(
        loss="quantile",
        quantile=0.9,
        max_iter=150,
        learning_rate=0.06,
        max_depth=5,
        categorical_features=categorical_mask,
        random_state=42,
    )
    upper_model.fit(X_all, y_all)

    residual_std = float(np.std(y_val - val_pred)) if len(y_val) > 1 else 2.0

    bundle = {
        "model_version": datetime.now(timezone.utc).strftime("v%Y%m%d%H%M%S"),
        "algorithm": "HistGradientBoostingRegressor",
        "point_model": final_point_model,
        "lower_model": lower_model,
        "upper_model": upper_model,
        "residual_std": residual_std,
        "feature_columns": FEATURE_COLUMNS,
    }
    save_model_bundle(artifacts_dir, bundle)

    return {
        "bundle": bundle,
        "train_start_date": str(pd.Timestamp(unique_dates[0]).date()),
        "train_end_date": str(pd.Timestamp(unique_dates[-1]).date()),
        "metrics": {
            "mae": round(mae, 3),
            "rmse": round(rmse, 3),
            "wmape": round(wmape, 2),
            "baseline_mae": round(baseline_mae, 3),
            "baseline_wmape": round(baseline_wmape, 2),
            "mae_improvement_pct": round(improvement_pct, 2),
            "model_beat_baseline": bool(mae < baseline_mae),
            "evaluation_note": (
                "HistGradientBoostingRegressor outperformed 7-day moving average baseline on chronological holdout."
                if mae < baseline_mae
                else "7-day moving average baseline matched or outperformed HistGradientBoostingRegressor on this holdout split."
            ),
            "validation_rows": int(len(val_df)),
        },
        "feature_importances": feature_importances,
    }
