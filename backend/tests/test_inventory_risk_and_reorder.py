from app.services.inventory_service import compute_sku_inventory_metrics


def test_zero_stock_classified_critical_and_suggests_valid_order():
    prod = {
        "current_stock": 0,
        "lead_time_days": 2,
        "shelf_life_days": 10,
        "min_order_qty": 6,
        "unit_cost": 2.0,
        "perishability_tier": "PERISHABLE",
    }
    res = compute_sku_inventory_metrics(prod, [10.0] * 14, daily_std=2.0)
    assert res["stockout_risk"] == "CRITICAL"
    assert res["urgency"] == "IMMEDIATE"
    assert res["days_of_cover"] == 0.0
    assert res["suggested_order_qty"] >= 6
    assert res["suggested_order_qty"] % 6 == 0
    assert "Out of stock" in res["risk_reason"]
    assert "Order " in res["reorder_reason"]


def test_missing_lead_time_and_insufficient_history_edge_cases():
    prod = {
        "current_stock": 5,
        "lead_time_days": None,  # missing lead time
        "shelf_life_days": None,
        "min_order_qty": None,
        "unit_cost": 1.5,
        "perishability_tier": "STABLE",
    }
    # Empty predictions (insufficient history)
    res = compute_sku_inventory_metrics(prod, [], daily_std=0.0)
    assert res["suggested_order_qty"] >= 0
    assert res["days_of_cover"] == 99.0
    assert res["stockout_risk"] in ("CRITICAL", "HIGH", "MEDIUM", "LOW")
    assert res["risk_reason"]
    assert res["reorder_reason"]


def test_high_stock_perishable_triggers_spoilage_risk_and_zero_order():
    prod = {
        "current_stock": 120,
        "lead_time_days": 2,
        "shelf_life_days": 4,
        "min_order_qty": 10,
        "unit_cost": 1.0,
        "perishability_tier": "PERISHABLE",
    }
    res = compute_sku_inventory_metrics(prod, [10.0] * 14, daily_std=1.5)
    assert res["stockout_risk"] == "LOW"
    assert res["spoilage_risk"] == "HIGH"
    assert res["suggested_order_qty"] == 0
    assert "No reorder needed" in res["reorder_reason"]


def test_recommendations_endpoint_returns_reasons_and_does_not_auto_modify_stock(client):
    client.post("/api/v1/system/seed-demo", json={"days": 30, "force": True})
    client.post("/api/v1/forecasts/train", json={"horizon_days": 7})

    before_prods = {p["id"]: p["current_stock"] for p in client.get("/api/v1/products").get_json()["products"]}
    rec_res = client.get("/api/v1/inventory/recommendations")
    assert rec_res.status_code == 200
    recs = rec_res.get_json()["recommendations"]
    assert len(recs) == 15
    assert all("risk_reason" in r and "reorder_reason" in r and "urgency" in r for r in recs)
    assert all(r["suggested_order_qty"] >= 0 for r in recs)

    # Generating recommendations must NOT automatically alter product stock
    after_prods = {p["id"]: p["current_stock"] for p in client.get("/api/v1/products").get_json()["products"]}
    assert before_prods == after_prods
