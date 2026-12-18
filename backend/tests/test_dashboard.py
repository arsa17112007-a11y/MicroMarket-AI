def test_dashboard_reflects_seed_and_mutations(client):
    # Empty state
    empty_res = client.get("/api/v1/dashboard/summary")
    assert empty_res.status_code == 200
    empty_data = empty_res.get_json()
    assert empty_data["store_meta"]["data_mode"] == "EMPTY"
    assert empty_data["kpis"]["active_skus"] == 0

    # Seed 90-day synthetic demo data
    seed_res = client.post("/api/v1/system/seed-demo", json={"days": 90, "force": True})
    assert seed_res.status_code == 200

    dash = client.get("/api/v1/dashboard/summary").get_json()
    assert dash["store_meta"]["data_mode"] == "DEMO"
    assert "SYNTHETIC DEMO DATA" in dash["store_meta"]["demo_label"]
    assert dash["kpis"]["active_skus"] == 15
    assert dash["kpis"]["total_sales_records"] == 15 * 90
    assert dash["kpis"]["total_units_on_hand"] > 0
    assert dash["kpis"]["low_stock_count"] >= 3  # e.g., Baby Spinach (5<=12), Sourdough (6<=8), Cold Brew (9<=12)
    assert len(dash["category_breakdown"]) == 5
    assert sum(c["inventory_units"] for c in dash["category_breakdown"]) == dash["kpis"]["total_units_on_hand"]

    # Record a sale and verify dashboard totals update immediately
    products = client.get("/api/v1/products").get_json()["products"]
    target = next(p for p in products if p["current_stock"] >= 5)
    before_units = dash["kpis"]["total_units_on_hand"]
    before_records = dash["kpis"]["total_sales_records"]

    sale_res = client.post("/api/v1/sales", json={"product_id": target["id"], "quantity_sold": 3})
    assert sale_res.status_code == 201

    dash_after = client.get("/api/v1/dashboard/summary").get_json()
    assert dash_after["kpis"]["total_units_on_hand"] == before_units - 3
    assert dash_after["kpis"]["total_sales_records"] == before_records + 1
