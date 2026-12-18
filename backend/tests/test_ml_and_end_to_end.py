def test_full_ai_pipeline_end_to_end(client):
    # 1. Seed 90-day synthetic grocery dataset
    seed_res = client.post("/api/v1/system/seed-demo", json={"days": 90, "force": True})
    assert seed_res.status_code == 200
    assert seed_res.get_json()["data_mode"] == "DEMO"

    # 2. Train HistGradientBoostingRegressor & generate 14-day forecasts + inventory recommendations
    train_res = client.post("/api/v1/forecasts/train", json={"horizon_days": 14})
    assert train_res.status_code == 201
    run = train_res.get_json()["run"]
    assert run["algorithm"] == "HistGradientBoostingRegressor"
    assert run["horizon_days"] == 14
    metrics = run["metrics"]
    assert metrics["mae"] >= 0
    assert metrics["baseline_mae"] >= 0
    assert metrics["validation_rows"] > 0

    # 3. Verify SKU forecast endpoint
    products = client.get("/api/v1/products").get_json()["products"]
    first_id = products[0]["id"]
    sku_fc = client.get(f"/api/v1/forecasts/products/{first_id}")
    assert sku_fc.status_code == 200
    fc_data = sku_fc.get_json()
    assert len(fc_data["forecasts"]) == 14
    for pt in fc_data["forecasts"]:
        assert pt["lower_bound"] <= pt["predicted_qty"] <= pt["upper_bound"]

    # 4. Verify Smart Inventory Recommendations & Restock action
    rec_res = client.get("/api/v1/inventory/recommendations")
    assert rec_res.status_code == 200
    recs = rec_res.get_json()["recommendations"]
    assert len(recs) == len(products)
    pending_order = next((r for r in recs if r["suggested_order_qty"] > 0), None)
    assert pending_order is not None

    act_res = client.post(
        f"/api/v1/inventory/recommendations/{pending_order['id']}/action",
        json={"action": "ORDERED"},
    )
    assert act_res.status_code == 200
    assert act_res.get_json()["recommendation"]["status"] == "ORDERED"

    # 5. Verify Explainable AI (Global + Local)
    g_exp = client.get("/api/v1/explain/global")
    assert g_exp.status_code == 200
    assert g_exp.get_json()["available"] is True
    assert len(g_exp.get_json()["bucket_importances"]) > 0

    p_exp = client.get(f"/api/v1/explain/products/{first_id}")
    assert p_exp.status_code == 200
    assert p_exp.get_json()["available"] is True
    assert len(p_exp.get_json()["avg_buckets"]) > 0

    # 6. Verify What-If Simulator (non-destructive)
    sim_res = client.post(
        "/api/v1/simulate",
        json={
            "product_id": first_id,
            "horizon_days": 14,
            "price_change_pct": -10,
            "promo_active": True,
            "discount_pct": 15,
            "demand_shock_pct": 20,
        },
    )
    assert sim_res.status_code == 200
    sim_data = sim_res.get_json()
    assert len(sim_data["daily_comparison"]) == 14
    assert sim_data["simulated_summary"]["total_units"] > 0

    # 7. Verify Dashboard summary aggregates all modules
    dash_res = client.get("/api/v1/dashboard/summary")
    assert dash_res.status_code == 200
    dash = dash_res.get_json()
    assert dash["store_meta"]["data_mode"] == "DEMO"
    assert dash["kpis"]["active_skus"] == 15
    assert dash["kpis"]["forecast_7d_revenue"] > 0
    assert len(dash["category_breakdown"]) == 5


def test_7day_and_30day_forecasts_and_non_negative(client):
    client.post("/api/v1/system/seed-demo", json={"days": 90, "force": True})
    products = client.get("/api/v1/products").get_json()["products"]
    pid = products[0]["id"]

    for horizon in (7, 30):
        res = client.post("/api/v1/forecasts/train", json={"horizon_days": horizon})
        assert res.status_code == 201
        run = res.get_json()["run"]
        assert run["horizon_days"] == horizon
        assert "model_beat_baseline" in run["metrics"]

        sku_fc = client.get(f"/api/v1/forecasts/products/{pid}").get_json()
        assert len(sku_fc["forecasts"]) == horizon
        assert all(f["predicted_qty"] >= 0 for f in sku_fc["forecasts"])


def test_sparse_new_product_uses_honest_fallback(client):
    # Create 1 live product with 25 days of sales (to train HGBR) + 1 brand new SKU with 2 days of sales
    prod_csv = (
        "sku,name,category,unit_cost,selling_price,current_stock\n"
        "MATURE-1,Mature Milk,Dairy & Eggs,1.5,3.0,30\n"
        "NEW-1,Brand New Cheese,Dairy & Eggs,2.0,4.5,15\n"
    )
    client.post("/api/v1/products/import", json={"csv": prod_csv})

    from datetime import date, timedelta
    start = date(2026, 11, 1)
    rows = ["sku,sale_date,quantity_sold"]
    for i in range(25):
        d = (start + timedelta(days=i)).isoformat()
        rows.append(f"MATURE-1,{d},{10 + (i % 4)}")
    # New SKU only has 2 days of sales
    rows.append(f"NEW-1,{(start + timedelta(days=23)).isoformat()},4")
    rows.append(f"NEW-1,{(start + timedelta(days=24)).isoformat()},6")
    client.post("/api/v1/sales/import", json={"csv": "\n".join(rows)})

    train_res = client.post("/api/v1/forecasts/train", json={"horizon_days": 7})
    assert train_res.status_code == 201

    prods = {p["sku"]: p for p in client.get("/api/v1/products").get_json()["products"]}
    new_fc = client.get(f"/api/v1/forecasts/products/{prods['NEW-1']['id']}").get_json()
    assert len(new_fc["forecasts"]) == 7
    pt0 = new_fc["forecasts"][0]
    assert pt0["explanation"]["is_fallback"] is True
    assert pt0["explanation"]["limited_reliability"] is True
    # Must NOT fabricate confidence intervals for fallback
    assert pt0["lower_bound"] == pt0["predicted_qty"] == pt0["upper_bound"]


def test_densify_handles_missing_dates_and_zero_sales_without_leakage():
    import pandas as pd
    from app.ml.features import densify_sales_dataframe

    prods = pd.DataFrame([{"id": 1, "category_id": 1, "shelf_life_days": 10, "perishability_tier": "PERISHABLE", "selling_price": 3.0}])
    sales = pd.DataFrame([
        {"product_id": 1, "sale_date": "2026-12-01", "quantity_sold": 10, "unit_price": 3.0, "promo_active": 0, "discount_pct": 0.0},
        {"product_id": 1, "sale_date": "2026-12-04", "quantity_sold": 20, "unit_price": 3.0, "promo_active": 0, "discount_pct": 0.0},
    ])
    grid = densify_sales_dataframe(prods, sales)
    assert len(grid) == 4  # Dec 1, 2, 3, 4
    # Dec 2 and Dec 3 had missing dates -> must be filled with 0.0
    assert grid.iloc[1]["quantity_sold"] == 0.0
    assert grid.iloc[2]["quantity_sold"] == 0.0
    # Leak-free check: lag_1 on Dec 2 must equal Dec 1's 10.0, NOT Dec 4's 20.0
    assert grid.iloc[1]["lag_1"] == 10.0
    assert grid.iloc[3]["lag_1"] == 0.0
