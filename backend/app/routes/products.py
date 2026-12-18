from flask import Blueprint, jsonify, request
from app.services import product_service

products_bp = Blueprint("products", __name__, url_prefix="/api/v1/products")


@products_bp.get("/categories")
def get_categories():
    return jsonify({"categories": product_service.list_categories()})


@products_bp.get("")
def list_products():
    search = request.args.get("search", "")
    category_id = request.args.get("category_id", type=int)
    include_inactive = request.args.get("include_inactive", "false").lower() == "true"
    items = product_service.list_products(search=search, category_id=category_id, include_inactive=include_inactive)
    return jsonify({"products": items})


@products_bp.get("/<int:product_id>")
def get_product(product_id: int):
    return jsonify({"product": product_service.get_product(product_id)})


@products_bp.post("")
def create_product():
    payload = request.get_json(silent=True) or {}
    product = product_service.create_product(payload)
    return jsonify({"product": product}), 201


@products_bp.put("/<int:product_id>")
def update_product(product_id: int):
    payload = request.get_json(silent=True) or {}
    product = product_service.update_product(product_id, payload)
    return jsonify({"product": product})


@products_bp.delete("/<int:product_id>")
def delete_product(product_id: int):
    return jsonify(product_service.delete_product(product_id))


@products_bp.post("/import")
def import_products():
    payload = request.get_json(silent=True) or {}
    result = product_service.import_products_csv(
        csv_text=payload.get("csv", ""),
        replace_demo=bool(payload.get("replace_demo", False)),
    )
    return jsonify(result), 201
