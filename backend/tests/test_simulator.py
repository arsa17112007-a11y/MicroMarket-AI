def test_simulator_price_promo_and_db_unchanged(client):
    client.post("/api/v1/system/seed-demo", json={"days": 60, "force": True})
    client.post("/api/v1/forecasts/train", json={"horizon_days": 14})

    before_prods = client.get("/api/v1/products").get_json()["products"]
    target = before_prods[0]
    before_sales_cnt = len(client.get("/api/v1/sales?limit=1000").get_json()["sales"])

    sim_res = client.post(
        "/api/v1/simulate",
        json={
            "product_id": target["id"],
            "horizon_days": 14,
            "price_change_pct": -10,
            "promo_active": True,
            "discount_pct": 15,
            "demand_shock_pct": 10,
        },
    )
    assert sim_res.status_code == 200
    data = sim_res.get_json()
    assert data["parameters"]["effective_sim_price"] < target["selling_price"]
    assert "units_change_pct" in data["deltas"]
    assert "revenue_change_pct" in data["deltas"]
    assert len(data["assumptions"]) >= 2

    # Database records must remain 100% unchanged after simulation
    after_prods = client.get("/api/v1/products").get_json()["products"]
    after_target = next(p for p in after_prods if p["id"] == target["id"])
    assert after_target["selling_price"] == target["selling_price"]
    assert after_target["current_stock"] == target["current_stock"]
    after_sales_cnt = len(client.get("/api/v1/sales?limit=1000").get_json()["sales"])
    assert after_sales_cnt == before_sales_cnt


def test_simulator_invalid_inputs_and_assumption_based_fallback(client):
    prod_csv = "sku,name,category,unit_cost,selling_price,current_stock\nSIM-1,Flat Price Item,Pantry,2.0,5.0,20\n"
    client.post("/api/v1/products/import", json={"csv": prod_csv})
    client.post("/api/v1/sales/import", json={"csv": "sku,sale_date,quantity_sold,unit_price\nSIM-1,2026-12-10,5,5.0\nSIM-1,2026-12-11,6,5.0\n"})
    client.post("/api/v1/forecasts/train", json={"horizon_days": 7})

    prods = client.get("/api/v1/products").get_json()["products"]
    pid = prods[0]["id"]

    # Invalid input bounds
    bad = client.post("/api/v1/simulate", json={"product_id": pid, "price_change_pct": 500})
    assert bad.status_code == 400
    assert bad.get_json()["error"]["code"] == "VALIDATION_ERROR"

    bad_str = client.post("/api/v1/simulate", json={"product_id": pid, "horizon_days": "abc"})
    assert bad_str.status_code == 400

    # Sparse / single-price SKU must be clearly labeled assumption-based
    res = client.post("/api/v1/simulate", json={"product_id": pid, "horizon_days": 7, "price_change_pct": -10})
    assert res.status_code == 200
    body = res.get_json()
    assert body["is_assumption_based"] is True
    assert body["elasticity_mode"] == "ASSUMPTION_BASED"
    assert any("assumption-based" in a.lower() for a in body["assumptions"])
