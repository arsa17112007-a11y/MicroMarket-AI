from flask import Blueprint, jsonify
from app.services import explain_service

explain_bp = Blueprint("explain", __name__, url_prefix="/api/v1/explain")


@explain_bp.get("/global")
def global_explain():
    return jsonify(explain_service.get_global_explainability())


@explain_bp.get("/products/<int:product_id>")
def product_explain(product_id: int):
    return jsonify(explain_service.get_product_explainability(product_id))
