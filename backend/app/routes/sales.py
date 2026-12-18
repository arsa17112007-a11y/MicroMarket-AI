from flask import Blueprint, jsonify, request
from app.services import sales_service

sales_bp = Blueprint("sales", __name__, url_prefix="/api/v1/sales")


@sales_bp.get("")
def list_sales():
    product_id = request.args.get("product_id", type=int)
    start_date = request.args.get("start_date")
    end_date = request.args.get("end_date")
    limit = request.args.get("limit", default=100, type=int)
    items = sales_service.list_sales(
        product_id=product_id,
        start_date=start_date,
        end_date=end_date,
        limit=limit,
    )
    return jsonify({"sales": items})


@sales_bp.post("")
def create_sale():
    payload = request.get_json(silent=True) or {}
    result = sales_service.create_sale(payload)
    if "sales" in result:
        return jsonify(result), 201
    return jsonify({"sale": result}), 201


@sales_bp.post("/import")
def import_sales():
    payload = request.get_json(silent=True) or {}
    result = sales_service.import_sales_csv(
        csv_text=payload.get("csv", ""),
        replace_demo=bool(payload.get("replace_demo", False)),
    )
    return jsonify(result), 201


@sales_bp.get("/daily-summary")
def daily_summary():
    days = request.args.get("days", default=30, type=int)
    return jsonify({"daily_summary": sales_service.get_daily_sales_summary(days=days)})
