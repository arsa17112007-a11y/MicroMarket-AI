import math
from flask import current_app
from app.db.connection import get_db
from app.errors import ApiError


def compute_sku_inventory_metrics(
    product: dict,
    daily_predictions: list[float],
    daily_std: float,
    service_level_z: float = 1.65,
    review_period_days: int = 7,
) -> dict:
    """
    Compute Safety Stock, Reorder Point (ROP), Days of Cover, Suggested Order Qty (with perishability cap),
    and Stockout/Spoilage risk levels.
    """
    current_stock = max(0, int(product.get("current_stock") or 0))
    lead_time = max(1, int(product.get("lead_time_days") or 3))
    shelf_life = max(1, int(product.get("shelf_life_days") or 30))
    moq = max(1, int(product.get("min_order_qty") or 1))
    unit_cost = max(0.0, float(product.get("unit_cost") or 0.0))

    if not daily_predictions:
        daily_predictions = [0.0]

    avg_daily = sum(daily_predictions) / len(daily_predictions)
    lead_demand = sum(daily_predictions[: min(lead_time, len(daily_predictions))])
    if lead_time > len(daily_predictions):
        lead_demand += avg_daily * (lead_time - len(daily_predictions))

    safety_stock = service_level_z * max(daily_std, 0.5) * math.sqrt(lead_time)
    rop = lead_demand + safety_stock

    if current_stock <= 0:
        days_of_cover = 0.0
    elif avg_daily > 0.05:
        days_of_cover = current_stock / avg_daily
    else:
        days_of_cover = 99.0

    # Target stock covers lead time + review period + safety stock
    cover_days = lead_time + review_period_days
    target_demand = sum(daily_predictions[: min(cover_days, len(daily_predictions))])
    if cover_days > len(daily_predictions):
        target_demand += avg_daily * (cover_days - len(daily_predictions))
    target_stock = target_demand + safety_stock

    # Perishability cap: never recommend stock that exceeds 95% of shelf-life demand
    perish_capped = False
    max_shelf_stock = avg_daily * shelf_life * 0.95
    if product.get("perishability_tier") in ("PERISHABLE", "SEMI_PERISHABLE"):
        capped_target = max(lead_demand + safety_stock * 0.5, max_shelf_stock)
        if capped_target < target_stock:
            target_stock = capped_target
            perish_capped = True

    raw_order = max(0.0, target_stock - current_stock)
    if raw_order > 0 and current_stock <= rop:
        suggested_qty = int(math.ceil(raw_order / moq) * moq)
    elif current_stock <= 0 and avg_daily > 0:
        suggested_qty = moq
    else:
        suggested_qty = 0

    if current_stock <= 0 or days_of_cover < lead_time:
        stockout_risk = "CRITICAL"
    elif current_stock <= rop:
        stockout_risk = "HIGH"
    elif current_stock <= rop * 1.25:
        stockout_risk = "MEDIUM"
    else:
        stockout_risk = "LOW"

    # Spoilage risk: if current_stock exceeds shelf-life demand
    shelf_demand = avg_daily * shelf_life
    if product.get("perishability_tier") == "STABLE":
        spoilage_risk = "LOW"
    elif current_stock > shelf_demand * 1.15 and current_stock > 0:
        spoilage_risk = "HIGH"
    elif current_stock > shelf_demand * 0.90 and current_stock > 0:
        spoilage_risk = "MEDIUM"
    else:
        spoilage_risk = "LOW"

    risk_reason, reorder_reason, urgency = _build_risk_and_reorder_reasons(
        current_stock=current_stock,
        days_of_cover=round(min(days_of_cover, 99.0), 1),
        lead_time=lead_time,
        shelf_life=shelf_life,
        rop=round(rop, 1),
        safety_stock=round(safety_stock, 1),
        suggested_qty=suggested_qty,
        moq=moq,
        stockout_risk=stockout_risk,
        perish_capped=perish_capped,
    )

    return {
        "current_stock": current_stock,
        "forecasted_demand_horizon": round(sum(daily_predictions), 2),
        "days_of_cover": round(min(days_of_cover, 99.0), 1),
        "safety_stock": round(safety_stock, 1),
        "reorder_point": round(rop, 1),
        "suggested_order_qty": suggested_qty,
        "stockout_risk": stockout_risk,
        "spoilage_risk": spoilage_risk,
        "estimated_order_cost": round(suggested_qty * unit_cost, 2),
        "urgency": urgency,
        "risk_reason": risk_reason,
        "reorder_reason": reorder_reason,
    }


def _build_risk_and_reorder_reasons(
    current_stock: int,
    days_of_cover: float,
    lead_time: int,
    shelf_life: int,
    rop: float,
    safety_stock: float,
    suggested_qty: int,
    moq: int,
    stockout_risk: str,
    perish_capped: bool = False,
) -> tuple[str, str, str]:
    urgency_map = {
        "CRITICAL": "IMMEDIATE",
        "HIGH": "SOON",
        "MEDIUM": "WATCH",
        "LOW": "NORMAL",
    }
    urgency = urgency_map.get(stockout_risk, "NORMAL")

    if current_stock <= 0:
        risk_reason = "Out of stock (0 units on hand)."
    elif stockout_risk == "CRITICAL":
        risk_reason = f"{days_of_cover}d cover is below the {lead_time}d supplier lead time."
    elif stockout_risk == "HIGH":
        risk_reason = f"Stock ({current_stock}) is at or below Reorder Point ({rop})."
    elif stockout_risk == "MEDIUM":
        risk_reason = f"Stock ({current_stock}) is within 25% buffer above Reorder Point ({rop})."
    else:
        risk_reason = f"Healthy buffer: {days_of_cover}d cover, above Reorder Point ({rop})."

    if suggested_qty > 0:
        cap_note = f" (capped for {shelf_life}d shelf life)" if perish_capped else ""
        reorder_reason = (
            f"Order {suggested_qty} units (MOQ {moq}) to cover {lead_time}d lead time + 7d cycle + {safety_stock} safety stock{cap_note}."
        )
    else:
        reorder_reason = f"No reorder needed: stock ({current_stock}) exceeds Reorder Point ({rop})."

    return risk_reason, reorder_reason, urgency


def list_recommendations(risk: str | None = None, status: str | None = None) -> list[dict]:
    with get_db() as conn:
        latest = conn.execute("SELECT id FROM forecast_runs ORDER BY id DESC LIMIT 1").fetchone()
        if not latest:
            return []

        query = """
            SELECT r.*, p.sku, p.name AS product_name, p.supplier_name, p.unit_cost,
                   p.selling_price, p.lead_time_days, p.shelf_life_days, p.min_order_qty,
                   c.name AS category_name, c.perishability_tier, fr.horizon_days, fr.is_demo
            FROM inventory_recommendations r
            JOIN products p ON r.product_id = p.id
            JOIN categories c ON p.category_id = c.id
            JOIN forecast_runs fr ON r.run_id = fr.id
            WHERE r.run_id = ? AND p.is_active = 1
        """
        params: list = [latest["id"]]
        if risk:
            query += " AND r.stockout_risk = ?"
            params.append(risk.upper())
        if status:
            query += " AND r.status = ?"
            params.append(status.upper())

        query += """
            ORDER BY
                CASE r.stockout_risk
                    WHEN 'CRITICAL' THEN 1
                    WHEN 'HIGH' THEN 2
                    WHEN 'MEDIUM' THEN 3
                    ELSE 4
                END,
                r.suggested_order_qty DESC
        """
        rows = conn.execute(query, params).fetchall()
        results = []
        for r in rows:
            item = dict(r)
            risk_reason, reorder_reason, urgency = _build_risk_and_reorder_reasons(
                current_stock=item["current_stock"],
                days_of_cover=item["days_of_cover"],
                lead_time=item["lead_time_days"],
                shelf_life=item["shelf_life_days"],
                rop=item["reorder_point"],
                safety_stock=item["safety_stock"],
                suggested_qty=item["suggested_order_qty"],
                moq=item["min_order_qty"],
                stockout_risk=item["stockout_risk"],
            )
            item["risk_reason"] = risk_reason
            item["reorder_reason"] = reorder_reason
            item["urgency"] = urgency
            results.append(item)
        return results


def act_on_recommendation(rec_id: int, action: str) -> dict:
    action_upper = action.upper()
    if action_upper not in ("ORDERED", "DISMISSED"):
        raise ApiError("VALIDATION_ERROR", "action must be ORDERED or DISMISSED", 400)

    with get_db() as conn:
        rec = conn.execute("SELECT * FROM inventory_recommendations WHERE id = ?", (rec_id,)).fetchone()
        if not rec:
            raise ApiError("NOT_FOUND", f"Recommendation {rec_id} not found", 404)

        if rec["status"] != "PENDING":
            raise ApiError("CONFLICT", f"Recommendation is already {rec['status']}", 409)

        if action_upper == "ORDERED" and rec["suggested_order_qty"] > 0:
            prod = conn.execute("SELECT current_stock, is_demo FROM products WHERE id = ?", (rec["product_id"],)).fetchone()
            new_stock = prod["current_stock"] + rec["suggested_order_qty"]
            conn.execute(
                "UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?",
                (new_stock, rec["product_id"]),
            )
            conn.execute(
                """
                INSERT INTO inventory_movements (product_id, movement_type, quantity_delta, stock_after, notes, is_demo)
                VALUES (?, 'RESTOCK', ?, ?, ?, ?)
                """,
                (
                    rec["product_id"],
                    rec["suggested_order_qty"],
                    new_stock,
                    f"Restock from recommendation #{rec_id}",
                    prod["is_demo"],
                ),
            )
            conn.execute(
                "UPDATE inventory_recommendations SET status = 'ORDERED', current_stock = ? WHERE id = ?",
                (new_stock, rec_id),
            )
        else:
            conn.execute("UPDATE inventory_recommendations SET status = 'DISMISSED' WHERE id = ?", (rec_id,))

        updated = conn.execute("SELECT * FROM inventory_recommendations WHERE id = ?", (rec_id,)).fetchone()
        return dict(updated)


def adjust_inventory(data: dict) -> dict:
    try:
        product_id = int(data.get("product_id") or 0)
        delta = int(data.get("quantity_delta") or 0)
    except (TypeError, ValueError) as exc:
        raise ApiError("VALIDATION_ERROR", f"Invalid numeric field: {exc}", 400) from exc

    movement_type = str(data.get("movement_type") or "ADJUSTMENT").upper()
    notes = str(data.get("notes") or "").strip()

    if movement_type not in ("RESTOCK", "ADJUSTMENT", "SPOILAGE"):
        raise ApiError("VALIDATION_ERROR", "movement_type must be RESTOCK, ADJUSTMENT, or SPOILAGE", 400)
    if delta == 0:
        raise ApiError("VALIDATION_ERROR", "quantity_delta must be non-zero", 400)

    with get_db() as conn:
        prod = conn.execute("SELECT * FROM products WHERE id = ? AND is_active = 1", (product_id,)).fetchone()
        if not prod:
            raise ApiError("NOT_FOUND", f"Product {product_id} not found", 404)

        new_stock = prod["current_stock"] + delta
        if new_stock < 0:
            raise ApiError("VALIDATION_ERROR", "Resulting stock cannot be negative", 400)

        conn.execute(
            "UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?",
            (new_stock, product_id),
        )
        conn.execute(
            """
            INSERT INTO inventory_movements (product_id, movement_type, quantity_delta, stock_after, notes, is_demo)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (product_id, movement_type, delta, new_stock, notes or f"Manual {movement_type}", prod["is_demo"]),
        )
        return {"product_id": product_id, "current_stock": new_stock, "movement_type": movement_type}
