from flask import Blueprint, jsonify, request
from app.services import inventory_service

inventory_bp = Blueprint("inventory", __name__, url_prefix="/api/v1/inventory")


@inventory_bp.get("/recommendations")
def recommendations():
    risk = request.args.get("risk")
    status = request.args.get("status")
    items = inventory_service.list_recommendations(risk=risk, status=status)
    return jsonify({"recommendations": items})


@inventory_bp.post("/recommendations/<int:rec_id>/action")
def act_on_recommendation(rec_id: int):
    payload = request.get_json(silent=True) or {}
    rec = inventory_service.act_on_recommendation(rec_id, payload.get("action", ""))
    return jsonify({"recommendation": rec})


@inventory_bp.post("/adjust")
def adjust():
    payload = request.get_json(silent=True) or {}
    return jsonify(inventory_service.adjust_inventory(payload))
