def test_product_crud_and_live_mode(client):
    # Seed categories first via demo, then clear demo so categories remain? No, categories are created on import or seed.
    # Let's seed demo, clear demo, or create via CSV import.
    csv_data = "sku,name,category,unit_cost,selling_price,current_stock,lead_time_days,shelf_life_days\nLIVE-001,Fresh Milk,Dairy & Eggs,1.5,3.0,20,2,7\n"
    res = client.post("/api/v1/products/import", json={"csv": csv_data})
    assert res.status_code == 201
    assert res.get_json()["data_mode"] == "LIVE"

    list_res = client.get("/api/v1/products")
    assert list_res.status_code == 200
    products = list_res.get_json()["products"]
    assert len(products) == 1
    assert products[0]["sku"] == "LIVE-001"
    assert products[0]["is_demo"] == 0

    prod_id = products[0]["id"]
    upd = client.put(f"/api/v1/products/{prod_id}", json={"selling_price": 3.49})
    assert upd.status_code == 200
    assert upd.get_json()["product"]["selling_price"] == 3.49


def test_sales_deducts_stock_and_prevents_oversell(client):
    csv_data = "sku,name,category,unit_cost,selling_price,current_stock\nLIVE-002,Sourdough,Bakery,1.2,4.0,5\n"
    client.post("/api/v1/products/import", json={"csv": csv_data})
    prod_id = client.get("/api/v1/products").get_json()["products"][0]["id"]

    sale_res = client.post("/api/v1/sales", json={"product_id": prod_id, "quantity_sold": 3})
    assert sale_res.status_code == 201
    assert sale_res.get_json()["sale"]["revenue"] == 12.0

    prod = client.get(f"/api/v1/products/{prod_id}").get_json()["product"]
    assert prod["current_stock"] == 2

    # Oversell must fail with 409
    bad_sale = client.post("/api/v1/sales", json={"product_id": prod_id, "quantity_sold": 5})
    assert bad_sale.status_code == 409
    assert bad_sale.get_json()["error"]["code"] == "INSUFFICIENT_STOCK"


def test_import_refuses_to_mix_with_demo_unless_replaced(client):
    seed_res = client.post("/api/v1/system/seed-demo", json={"days": 10, "force": True})
    assert seed_res.status_code == 200

    csv_data = "sku,name,category,unit_cost,selling_price,current_stock\nREAL-001,Real Item,Pantry,1.0,2.5,10\n"
    blocked = client.post("/api/v1/products/import", json={"csv": csv_data, "replace_demo": False})
    assert blocked.status_code == 409
    assert blocked.get_json()["error"]["code"] == "DEMO_MIX_PREVENTED"

    replaced = client.post("/api/v1/products/import", json={"csv": csv_data, "replace_demo": True})
    assert replaced.status_code == 201
    assert replaced.get_json()["data_mode"] == "LIVE"

    products = client.get("/api/v1/products").get_json()["products"]
    assert len(products) == 1
    assert products[0]["sku"] == "REAL-001"
    assert products[0]["is_demo"] == 0


def test_product_soft_delete_preserves_sales_and_validates_inputs(client):
    csv_data = "sku,name,category,unit_cost,selling_price,current_stock\nLIVE-DEL,Temp Bread,Bakery,1.0,3.0,10\n"
    client.post("/api/v1/products/import", json={"csv": csv_data})
    prod_id = client.get("/api/v1/products").get_json()["products"][0]["id"]

    # Invalid inputs rejected on backend
    bad_price = client.put(f"/api/v1/products/{prod_id}", json={"selling_price": -5})
    assert bad_price.status_code == 400
    bad_num = client.put(f"/api/v1/products/{prod_id}", json={"current_stock": "abc"})
    assert bad_num.status_code == 400

    # Record a sale, then soft-delete product
    sale = client.post("/api/v1/sales", json={"product_id": prod_id, "quantity_sold": 2})
    assert sale.status_code == 201

    del_res = client.delete(f"/api/v1/products/{prod_id}")
    assert del_res.status_code == 200
    assert client.get("/api/v1/products").get_json()["products"] == []

    # Historical sales record is preserved
    sales_hist = client.get("/api/v1/sales").get_json()["sales"]
    assert len(sales_hist) == 1
    assert sales_hist[0]["quantity_sold"] == 2


def test_multi_item_sale_atomic_rollback_and_dashboard_sync(client):
    csv_data = (
        "sku,name,category,unit_cost,selling_price,current_stock\n"
        "M-1,Milk,Dairy & Eggs,1.5,3.0,10\n"
        "M-2,Eggs,Dairy & Eggs,2.0,4.0,2\n"
    )
    client.post("/api/v1/products/import", json={"csv": csv_data})
    prods = {p["sku"]: p for p in client.get("/api/v1/products").get_json()["products"]}

    # Basket where 2nd item exceeds stock -> entire transaction must roll back!
    bad_basket = client.post(
        "/api/v1/sales",
        json={
            "sale_date": "2026-12-15",
            "items": [
                {"product_id": prods["M-1"]["id"], "quantity_sold": 4},
                {"product_id": prods["M-2"]["id"], "quantity_sold": 5},
            ],
        },
    )
    assert bad_basket.status_code == 409
    assert bad_basket.get_json()["error"]["code"] == "INSUFFICIENT_STOCK"

    # M-1 stock must still be 10 (rolled back!)
    m1_after = client.get(f"/api/v1/products/{prods['M-1']['id']}").get_json()["product"]
    assert m1_after["current_stock"] == 10

    # Valid multi-item transaction
    ok_basket = client.post(
        "/api/v1/sales",
        json={
            "sale_date": "2026-12-15",
            "items": [
                {"product_id": prods["M-1"]["id"], "quantity_sold": 3},
                {"product_id": prods["M-2"]["id"], "quantity_sold": 2},
            ],
        },
    )
    assert ok_basket.status_code == 201
    assert len(ok_basket.get_json()["sales"]) == 2

    dash = client.get("/api/v1/dashboard/summary").get_json()
    assert dash["kpis"]["total_units_on_hand"] == 7  # (10-3) + (2-2)
    assert dash["kpis"]["total_sales_records"] == 2
    assert dash["kpis"]["total_revenue"] == 17.0  # 3*3.0 + 2*4.0


def test_sales_csv_import_validation(client):
    prod_csv = "sku,name,category,unit_cost,selling_price,current_stock\nCSV-1,Juice,Beverages,2.0,5.0,20\n"
    client.post("/api/v1/products/import", json={"csv": prod_csv})

    bad_date = client.post(
        "/api/v1/sales/import",
        json={"csv": "sku,sale_date,quantity_sold\nCSV-1,not-a-date,5\n"},
    )
    assert bad_date.status_code == 400
    assert "Row 2" in bad_date.get_json()["error"]["message"]

    bad_qty = client.post(
        "/api/v1/sales/import",
        json={"csv": "sku,sale_date,quantity_sold\nCSV-1,2026-12-15,0\n"},
    )
    assert bad_qty.status_code == 400

    ok = client.post(
        "/api/v1/sales/import",
        json={"csv": "sku,sale_date,quantity_sold\nCSV-1,2026-12-15,4\n"},
    )
    assert ok.status_code == 201
    assert ok.get_json()["imported"] == 1
