from app import create_app


def test_qa_validation_regressions(client):
    # 1. Invalid horizon_days on forecast train must return 400 (not 500)
    bad_h = client.post("/api/v1/forecasts/train", json={"horizon_days": "abc"})
    assert bad_h.status_code == 400
    assert bad_h.get_json()["error"]["code"] == "VALIDATION_ERROR"

    out_h = client.post("/api/v1/forecasts/train", json={"horizon_days": 999})
    assert out_h.status_code == 400

    # 2. Invalid numeric CSV values on products/import must return 400 (not 500)
    bad_csv = client.post(
        "/api/v1/products/import",
        json={"csv": "sku,name,category,unit_cost,selling_price\nBAD-1,Item,Pantry,not_a_num,2.5\n"},
    )
    assert bad_csv.status_code == 400
    assert "Row 2" in bad_csv.get_json()["error"]["message"]

    # 3. Invalid numeric fields on inventory/adjust must return 400 (not 500)
    bad_adj = client.post(
        "/api/v1/inventory/adjust",
        json={"product_id": "xyz", "quantity_delta": 5},
    )
    assert bad_adj.status_code == 400
    assert bad_adj.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_persistence_across_app_restart(tmp_path):
    db_path = str(tmp_path / "persist.db")
    ml_dir = str(tmp_path / "ml")

    app1 = create_app({"TESTING": True, "DB_PATH": db_path, "ML_ARTIFACTS_PATH": ml_dir})
    c1 = app1.test_client()
    assert c1.post("/api/v1/system/seed-demo", json={"days": 45, "force": True}).status_code == 200
    assert c1.post("/api/v1/forecasts/train", json={"horizon_days": 7}).status_code == 201
    prods1 = c1.get("/api/v1/products").get_json()["products"]
    assert c1.post("/api/v1/sales", json={"product_id": prods1[0]["id"], "quantity_sold": 1}).status_code == 201

    # Simulate server restart with a brand new Flask app instance on same DB
    app2 = create_app({"TESTING": True, "DB_PATH": db_path, "ML_ARTIFACTS_PATH": ml_dir})
    c2 = app2.test_client()
    health = c2.get("/api/v1/health").get_json()
    assert health["data_mode"] == "DEMO"

    latest = c2.get("/api/v1/forecasts/latest").get_json()["run"]
    assert latest is not None
    assert latest["horizon_days"] == 7

    recs = c2.get("/api/v1/inventory/recommendations").get_json()["recommendations"]
    assert len(recs) == 15

    g_exp = c2.get("/api/v1/explain/global").get_json()
    assert g_exp["available"] is True
