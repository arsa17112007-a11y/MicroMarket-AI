import csv
import io
from app.db.connection import get_db
from app.db.seed import clear_demo_data
from app.errors import ApiError


def list_categories() -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, name, default_shelf_life_days, perishability_tier FROM categories ORDER BY name"
        ).fetchall()
        return [dict(r) for r in rows]


def list_products(search: str = "", category_id: int | None = None, include_inactive: bool = False) -> list[dict]:
    query = """
        SELECT p.*, c.name AS category_name, c.perishability_tier
        FROM products p
        JOIN categories c ON p.category_id = c.id
        WHERE 1=1
    """
    params: list = []
    if not include_inactive:
        query += " AND p.is_active = 1"
    if search:
        query += " AND (LOWER(p.name) LIKE ? OR LOWER(p.sku) LIKE ?)"
        like = f"%{search.lower()}%"
        params.extend([like, like])
    if category_id:
        query += " AND p.category_id = ?"
        params.append(category_id)
    query += " ORDER BY p.name ASC"

    with get_db() as conn:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]


def get_product(product_id: int) -> dict:
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT p.*, c.name AS category_name, c.perishability_tier
            FROM products p
            JOIN categories c ON p.category_id = c.id
            WHERE p.id = ?
            """,
            (product_id,),
        ).fetchone()
        if not row:
            raise ApiError("NOT_FOUND", f"Product {product_id} not found", 404)
        return dict(row)


def _validate_product_payload(data: dict, partial: bool = False) -> dict:
    required = ["sku", "name", "category_id", "unit_cost", "selling_price"]
    if not partial:
        missing = [f for f in required if f not in data or data[f] in (None, "")]
        if missing:
            raise ApiError("VALIDATION_ERROR", f"Missing required fields: {', '.join(missing)}", 400)

    cleaned = {}
    try:
        if "sku" in data:
            cleaned["sku"] = str(data["sku"]).strip().upper()
            if not cleaned["sku"]:
                raise ApiError("VALIDATION_ERROR", "sku cannot be empty", 400)
        if "name" in data:
            cleaned["name"] = str(data["name"]).strip()
            if not cleaned["name"]:
                raise ApiError("VALIDATION_ERROR", "name cannot be empty", 400)
        if "category_id" in data:
            cleaned["category_id"] = int(data["category_id"])
        if "unit_cost" in data:
            val = float(data["unit_cost"])
            if val < 0:
                raise ApiError("VALIDATION_ERROR", "unit_cost must be >= 0", 400)
            cleaned["unit_cost"] = val
        if "selling_price" in data:
            val = float(data["selling_price"])
            if val < 0:
                raise ApiError("VALIDATION_ERROR", "selling_price must be >= 0", 400)
            cleaned["selling_price"] = val
        if "current_stock" in data:
            val = int(data["current_stock"])
            if val < 0:
                raise ApiError("VALIDATION_ERROR", "current_stock must be >= 0", 400)
            cleaned["current_stock"] = val
        if "lead_time_days" in data:
            val = int(data["lead_time_days"])
            if val < 1:
                raise ApiError("VALIDATION_ERROR", "lead_time_days must be >= 1", 400)
            cleaned["lead_time_days"] = val
        if "shelf_life_days" in data:
            val = int(data["shelf_life_days"])
            if val < 1:
                raise ApiError("VALIDATION_ERROR", "shelf_life_days must be >= 1", 400)
            cleaned["shelf_life_days"] = val
        if "min_order_qty" in data:
            val = int(data["min_order_qty"])
            if val < 1:
                raise ApiError("VALIDATION_ERROR", "min_order_qty must be >= 1", 400)
            cleaned["min_order_qty"] = val
        if "supplier_name" in data:
            cleaned["supplier_name"] = str(data["supplier_name"]).strip()
    except (TypeError, ValueError) as exc:
        raise ApiError("VALIDATION_ERROR", f"Invalid numeric value: {exc}", 400) from exc
    return cleaned


def create_product(data: dict) -> dict:
    cleaned = _validate_product_payload(data, partial=False)
    with get_db() as conn:
        meta = conn.execute("SELECT data_mode FROM store_meta WHERE id = 1").fetchone()
        data_mode = meta["data_mode"] if meta else "EMPTY"
        is_demo = 1 if data_mode == "DEMO" else 0

        cat = conn.execute("SELECT id FROM categories WHERE id = ?", (cleaned["category_id"],)).fetchone()
        if not cat:
            raise ApiError("VALIDATION_ERROR", "Invalid category_id", 400)

        dup = conn.execute("SELECT id FROM products WHERE sku = ?", (cleaned["sku"],)).fetchone()
        if dup:
            raise ApiError("CONFLICT", f"SKU '{cleaned['sku']}' already exists", 409)

        stock = cleaned.get("current_stock", 0)
        cur = conn.execute(
            """
            INSERT INTO products (
                sku, name, category_id, unit_cost, selling_price,
                current_stock, lead_time_days, shelf_life_days,
                min_order_qty, supplier_name, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cleaned["sku"],
                cleaned["name"],
                cleaned["category_id"],
                cleaned["unit_cost"],
                cleaned["selling_price"],
                stock,
                cleaned.get("lead_time_days", 3),
                cleaned.get("shelf_life_days", 30),
                cleaned.get("min_order_qty", 1),
                cleaned.get("supplier_name", ""),
                is_demo,
            ),
        )
        new_id = cur.lastrowid
        if stock > 0:
            conn.execute(
                """
                INSERT INTO inventory_movements (product_id, movement_type, quantity_delta, stock_after, notes, is_demo)
                VALUES (?, 'RESTOCK', ?, ?, 'Initial stock on product creation', ?)
                """,
                (new_id, stock, stock, is_demo),
            )
        if data_mode == "EMPTY":
            conn.execute("UPDATE store_meta SET data_mode = 'LIVE', updated_at = datetime('now') WHERE id = 1")
    return get_product(new_id)


def update_product(product_id: int, data: dict) -> dict:
    existing = get_product(product_id)
    cleaned = _validate_product_payload(data, partial=True)
    if not cleaned:
        return existing

    fields = []
    values = []
    for key, val in cleaned.items():
        fields.append(f"{key} = ?")
        values.append(val)
    fields.append("updated_at = datetime('now')")
    values.append(product_id)

    with get_db() as conn:
        if "sku" in cleaned and cleaned["sku"] != existing["sku"]:
            dup = conn.execute(
                "SELECT id FROM products WHERE sku = ? AND id != ?", (cleaned["sku"], product_id)
            ).fetchone()
            if dup:
                raise ApiError("CONFLICT", f"SKU '{cleaned['sku']}' already exists", 409)

        conn.execute(f"UPDATE products SET {', '.join(fields)} WHERE id = ?", values)
    return get_product(product_id)


def delete_product(product_id: int) -> dict:
    get_product(product_id)
    with get_db() as conn:
        conn.execute("UPDATE products SET is_active = 0, updated_at = datetime('now') WHERE id = ?", (product_id,))
    return {"deleted": True, "id": product_id}


def import_products_csv(csv_text: str, replace_demo: bool = False, db_path: str | None = None) -> dict:
    if not csv_text or not csv_text.strip():
        raise ApiError("VALIDATION_ERROR", "CSV content is empty", 400)

    with get_db(db_path) as conn:
        meta = conn.execute("SELECT data_mode FROM store_meta WHERE id = 1").fetchone()
        if meta and meta["data_mode"] == "DEMO":
            if not replace_demo:
                raise ApiError(
                    "DEMO_MIX_PREVENTED",
                    "Cannot import real products while synthetic demo data is active. Clear demo data first or pass replace_demo=true.",
                    409,
                )

    if replace_demo:
        from flask import current_app
        clear_demo_data(db_path or current_app.config["DB_PATH"])

    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    required_cols = {"sku", "name", "category", "unit_cost", "selling_price"}
    if not reader.fieldnames or not required_cols.issubset(set(reader.fieldnames)):
        raise ApiError(
            "VALIDATION_ERROR",
            f"CSV must include columns: {', '.join(sorted(required_cols))}",
            400,
        )

    imported = 0
    with get_db(db_path) as conn:
        for idx, row in enumerate(reader, start=2):
            cat_name = (row.get("category") or "").strip()
            sku = (row.get("sku") or "").strip().upper()
            name = (row.get("name") or "").strip()
            if not sku or not name or not cat_name:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: sku, name, and category are required", 400)

            try:
                unit_cost = float(row["unit_cost"])
                selling_price = float(row["selling_price"])
                stock = int(row.get("current_stock") or 0)
                lead_time = int(row.get("lead_time_days") or 3)
                shelf_life = int(row.get("shelf_life_days") or 30)
                moq = int(row.get("min_order_qty") or 1)
            except (TypeError, ValueError) as exc:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: Invalid numeric value ({exc})", 400) from exc

            if unit_cost < 0 or selling_price < 0 or stock < 0 or lead_time < 1 or shelf_life < 1 or moq < 1:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: Numeric values out of valid range", 400)

            cat = conn.execute("SELECT id FROM categories WHERE LOWER(name) = LOWER(?)", (cat_name,)).fetchone()
            if not cat:
                cur = conn.execute(
                    "INSERT INTO categories (name, default_shelf_life_days, perishability_tier) VALUES (?, 30, 'STABLE')",
                    (cat_name,),
                )
                cat_id = cur.lastrowid
            else:
                cat_id = cat["id"]

            supplier = (row.get("supplier_name") or "").strip()

            conn.execute(
                """
                INSERT INTO products (
                    sku, name, category_id, unit_cost, selling_price,
                    current_stock, lead_time_days, shelf_life_days,
                    min_order_qty, supplier_name, is_demo
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                ON CONFLICT(sku) DO UPDATE SET
                    name = excluded.name,
                    category_id = excluded.category_id,
                    unit_cost = excluded.unit_cost,
                    selling_price = excluded.selling_price,
                    current_stock = excluded.current_stock,
                    lead_time_days = excluded.lead_time_days,
                    shelf_life_days = excluded.shelf_life_days,
                    min_order_qty = excluded.min_order_qty,
                    supplier_name = excluded.supplier_name,
                    is_demo = 0,
                    is_active = 1,
                    updated_at = datetime('now')
                """,
                (
                    sku,
                    name,
                    cat_id,
                    unit_cost,
                    selling_price,
                    stock,
                    lead_time,
                    shelf_life,
                    moq,
                    supplier,
                ),
            )
            imported += 1

        conn.execute("UPDATE store_meta SET data_mode = 'LIVE', updated_at = datetime('now') WHERE id = 1")
    return {"imported": imported, "data_mode": "LIVE"}
