def test_explainability_unavailable_before_training(client):
    client.post("/api/v1/system/seed-demo", json={"days": 30, "force": True})
    g = client.get("/api/v1/explain/global").get_json()
    assert g["available"] is False

    prods = client.get("/api/v1/products").get_json()["products"]
    p = client.get(f"/api/v1/explain/products/{prods[0]['id']}").get_json()
    assert p["available"] is False


def test_explainability_matches_forecast_and_inventory_calculations(client):
    client.post("/api/v1/system/seed-demo", json={"days": 60, "force": True})
    client.post("/api/v1/forecasts/train", json={"horizon_days": 14})

    g = client.get("/api/v1/explain/global").get_json()
    assert g["available"] is True
    assert "shap" not in g["explanation_method"].lower()
    assert len(g["bucket_importances"]) > 0
    assert len(g["decision_insights"]) > 0

    recs = {r["product_id"]: r for r in client.get("/api/v1/inventory/recommendations").get_json()["recommendations"]}
    first_pid = next(iter(recs.keys()))
    rec = recs[first_pid]

    p_exp = client.get(f"/api/v1/explain/products/{first_pid}").get_json()
    assert p_exp["available"] is True
    assert p_exp["demand_tier"] in ("HIGH", "MEDIUM", "LOW")
    assert round(p_exp["avg_predicted_daily"] - p_exp["recent_7d_avg"], 2) == p_exp["demand_delta"]
    assert p_exp["forecast_narrative"]

    # Risk & reorder explanations must match Phase 5 inventory_recommendations exactly
    assert p_exp["risk_explanation"]["stockout_risk"] == rec["stockout_risk"]
    assert p_exp["risk_explanation"]["days_of_cover"] == rec["days_of_cover"]
    assert p_exp["risk_explanation"]["reason"] == rec["risk_reason"]

    assert p_exp["reorder_explanation"]["suggested_order_qty"] == rec["suggested_order_qty"]
    assert p_exp["reorder_explanation"]["safety_stock"] == rec["safety_stock"]
    assert p_exp["reorder_explanation"]["reorder_point"] == rec["reorder_point"]
    assert p_exp["reorder_explanation"]["reason"] == rec["reorder_reason"]
