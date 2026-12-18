from flask import Blueprint, jsonify
from app.services import dashboard_service

dashboard_bp = Blueprint("dashboard", __name__, url_prefix="/api/v1/dashboard")


@dashboard_bp.get("/summary")
def summary():
    return jsonify(dashboard_service.get_dashboard_summary())
