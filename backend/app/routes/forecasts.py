from flask import Blueprint, jsonify, request
from app.errors import ApiError
from app.services import forecast_service

forecasts_bp = Blueprint("forecasts", __name__, url_prefix="/api/v1/forecasts")


@forecasts_bp.post("/train")
def train():
    payload = request.get_json(silent=True) or {}
    raw_horizon = payload.get("horizon_days", 14)
    try:
        horizon_days = int(raw_horizon)
    except (TypeError, ValueError) as exc:
        raise ApiError("VALIDATION_ERROR", "horizon_days must be an integer", 400) from exc
    if horizon_days < 1 or horizon_days > 60:
        raise ApiError("VALIDATION_ERROR", "horizon_days must be between 1 and 60", 400)
    run = forecast_service.train_and_generate_forecasts(horizon_days=horizon_days)
    return jsonify({"run": run}), 201


@forecasts_bp.get("/latest")
def latest():
    run = forecast_service.get_latest_forecast_run()
    return jsonify({"run": run})


@forecasts_bp.get("/products/<int:product_id>")
def product_forecast(product_id: int):
    return jsonify(forecast_service.get_product_forecast(product_id))
