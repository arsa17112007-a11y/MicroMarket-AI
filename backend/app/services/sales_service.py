import csv
import io
from datetime import date
from app.db.connection import get_db
from app.db.seed import clear_demo_data
from app.errors import ApiError


def list_sales(
    product_id: int | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    limit: int = 100,
) -> list[dict]:
    query = """
        SELECT s.*, p.sku, p.name AS product_name, c.name AS category_name
        FROM sales_records s
        JOIN products p ON s.product_id = p.id
        JOIN categories c ON p.category_id = c.id
        WHERE 1=1
    """
    params: list = []
    if product_id:
        query += " AND s.product_id = ?"
        params.append(product_id)
    if start_date:
        query += " AND s.sale_date >= ?"
        params.append(start_date)
    if end_date:
        query += " AND s.sale_date <= ?"
        params.append(end_date)
    query += " ORDER BY s.sale_date DESC, s.id DESC LIMIT ?"
    params.append(min(max(1, limit), 1000))

    with get_db() as conn:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]


def _validate_sale_item(item: dict) -> tuple[int, int, int, float, float | None]:
    if "product_id" not in item or "quantity_sold" not in item:
        raise ApiError("VALIDATION_ERROR", "Each sale item requires product_id and quantity_sold", 400)
    try:
        product_id = int(item["product_id"])
        qty = int(item["quantity_sold"])
        promo_active = 1 if item.get("promo_active") else 0
        discount_pct = float(item.get("discount_pct") or 0.0)
        unit_price = float(item["unit_price"]) if item.get("unit_price") not in (None, "") else None
    except (TypeError, ValueError) as exc:
        raise ApiError("VALIDATION_ERROR", f"Invalid numeric field in sale item: {exc}", 400) from exc

    if qty <= 0:
        raise ApiError("VALIDATION_ERROR", "quantity_sold must be > 0", 400)
    if discount_pct < 0 or discount_pct > 100:
        raise ApiError("VALIDATION_ERROR", "discount_pct must be between 0 and 100", 400)
    if unit_price is not None and unit_price < 0:
        raise ApiError("VALIDATION_ERROR", "unit_price must be >= 0", 400)
    return product_id, qty, promo_active, discount_pct, unit_price


def create_sale(data: dict) -> dict:
    """Create a single-item or multi-item sale atomically within a single SQLite transaction."""
    raw_items = data.get("items")
    if raw_items is not None:
        if not isinstance(raw_items, list) or len(raw_items) == 0:
            raise ApiError("VALIDATION_ERROR", "items must be a non-empty list", 400)
        items_to_process = raw_items
    else:
        required = ["product_id", "quantity_sold"]
        missing = [f for f in required if f not in data or data[f] is None]
        if missing:
            raise ApiError("VALIDATION_ERROR", f"Missing required fields: {', '.join(missing)}", 400)
        items_to_process = [data]

    sale_date = str(data.get("sale_date") or date.today().isoformat())
    try:
        date.fromisoformat(sale_date)
    except ValueError as exc:
        raise ApiError("VALIDATION_ERROR", "sale_date must be YYYY-MM-DD", 400) from exc

    parsed_items = [_validate_sale_item(it) for it in items_to_process]

    created_sales = []
    with get_db() as conn:
        for product_id, qty, promo_active, discount_pct, override_price in parsed_items:
            prod = conn.execute("SELECT * FROM products WHERE id = ? AND is_active = 1", (product_id,)).fetchone()
            if not prod:
                raise ApiError("NOT_FOUND", f"Active product {product_id} not found", 404)

            if prod["current_stock"] < qty:
                raise ApiError(
                    "INSUFFICIENT_STOCK",
                    f"Only {prod['current_stock']} units in stock for {prod['name']}",
                    409,
                    {"available_stock": prod["current_stock"], "requested": qty, "product_id": product_id},
                )

            base_price = override_price if override_price is not None else float(prod["selling_price"])
            effective_price = round(base_price * (1.0 - discount_pct / 100.0), 2)
            revenue = round(qty * effective_price, 2)
            new_stock = prod["current_stock"] - qty
            is_demo = prod["is_demo"]

            cur = conn.execute(
                """
                INSERT INTO sales_records (
                    product_id, sale_date, quantity_sold, unit_price,
                    promo_active, discount_pct, revenue, is_demo
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (product_id, sale_date, qty, effective_price, promo_active, discount_pct, revenue, is_demo),
            )
            sale_id = cur.lastrowid

            conn.execute(
                "UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?",
                (new_stock, product_id),
            )
            conn.execute(
                """
                INSERT INTO inventory_movements (product_id, movement_type, quantity_delta, stock_after, notes, is_demo)
                VALUES (?, 'SALE', ?, ?, ?, ?)
                """,
                (product_id, -qty, new_stock, f"Sale #{sale_id} on {sale_date}", is_demo),
            )

            row = conn.execute(
                """
                SELECT s.*, p.sku, p.name AS product_name
                FROM sales_records s
                JOIN products p ON s.product_id = p.id
                WHERE s.id = ?
                """,
                (sale_id,),
            ).fetchone()
            created_sales.append(dict(row))

    if raw_items is not None:
        return {"sales": created_sales, "sale": created_sales[0]}
    return created_sales[0]


def get_daily_sales_summary(days: int = 30) -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT
                sale_date,
                SUM(quantity_sold) AS total_units,
                ROUND(SUM(revenue), 2) AS total_revenue,
                COUNT(DISTINCT product_id) AS active_skus
            FROM sales_records
            GROUP BY sale_date
            ORDER BY sale_date DESC
            LIMIT ?
            """,
            (min(max(1, days), 365),),
        ).fetchall()
        return [dict(r) for r in reversed(rows)]


def import_sales_csv(csv_text: str, replace_demo: bool = False, db_path: str | None = None) -> dict:
    if not csv_text or not csv_text.strip():
        raise ApiError("VALIDATION_ERROR", "CSV content is empty", 400)

    with get_db(db_path) as conn:
        meta = conn.execute("SELECT data_mode FROM store_meta WHERE id = 1").fetchone()
        if meta and meta["data_mode"] == "DEMO":
            if not replace_demo:
                raise ApiError(
                    "DEMO_MIX_PREVENTED",
                    "Cannot import real sales while synthetic demo data is active. Clear demo data first or pass replace_demo=true.",
                    409,
                )

    if replace_demo:
        from flask import current_app
        clear_demo_data(db_path or current_app.config["DB_PATH"])

    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    required_cols = {"sku", "sale_date", "quantity_sold"}
    if not reader.fieldnames or not required_cols.issubset(set(reader.fieldnames)):
        raise ApiError(
            "VALIDATION_ERROR",
            f"CSV must include columns: {', '.join(sorted(required_cols))}",
            400,
        )

    imported = 0
    with get_db(db_path) as conn:
        sku_map = {
            r["sku"]: (r["id"], r["selling_price"])
            for r in conn.execute("SELECT id, sku, selling_price FROM products WHERE is_demo = 0").fetchall()
        }
        batch = []
        for idx, row in enumerate(reader, start=2):
            sku = (row.get("sku") or "").strip().upper()
            if sku not in sku_map:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: Unknown live SKU '{sku}' in sales CSV", 400)
            sale_date_str = (row.get("sale_date") or "").strip()
            try:
                date.fromisoformat(sale_date_str)
            except ValueError as exc:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: Invalid sale_date '{sale_date_str}' (expected YYYY-MM-DD)", 400) from exc

            prod_id, default_price = sku_map[sku]
            try:
                qty = int(row["quantity_sold"])
                unit_price = float(row.get("unit_price") or default_price)
                promo_active = int(row.get("promo_active") or 0)
                discount_pct = float(row.get("discount_pct") or 0.0)
            except (TypeError, ValueError) as exc:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: Invalid numeric value ({exc})", 400) from exc

            if qty <= 0:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: quantity_sold must be > 0", 400)
            if unit_price < 0:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: unit_price must be >= 0", 400)
            if discount_pct < 0 or discount_pct > 100:
                raise ApiError("VALIDATION_ERROR", f"Row {idx}: discount_pct must be between 0 and 100", 400)

            revenue = round(qty * unit_price, 2)
            batch.append((prod_id, sale_date_str, qty, unit_price, promo_active, discount_pct, revenue, 0))
            imported += 1

        conn.executemany(
            """
            INSERT INTO sales_records (
                product_id, sale_date, quantity_sold, unit_price,
                promo_active, discount_pct, revenue, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            batch,
        )
        conn.execute("UPDATE store_meta SET data_mode = 'LIVE', updated_at = datetime('now') WHERE id = 1")
    return {"imported": imported, "data_mode": "LIVE"}
