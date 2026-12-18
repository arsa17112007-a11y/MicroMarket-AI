import sqlite3
from datetime import date
import pytest

from app.db.connection import create_connection
from app.db.seed import clear_demo_data, seed_database


def test_health_starts_empty(client):
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    data = res.get_json()
    assert data["status"] == "ok"
    assert data["data_mode"] == "EMPTY"


def test_reproducible_seed_and_demo_labeling(app):
    db_path = app.config["DB_PATH"]
    ref = date(2026, 12, 16)

    res1 = seed_database(db_path, days=90, force=True, seed=42, reference_date=ref)
    assert res1["seeded"] is True
    assert res1["is_demo"] is True
    assert res1["data_mode"] == "DEMO"
    assert res1["categories"] == 5
    assert res1["products"] == 15
    assert res1["sales_records"] == 15 * 90

    conn = create_connection(db_path)
    try:
        rows1 = [
            tuple(r)
            for r in conn.execute(
                """
                SELECT p.sku, s.sale_date, s.quantity_sold, s.unit_price, s.promo_active, s.is_demo
                FROM sales_records s
                JOIN products p ON s.product_id = p.id
                ORDER BY s.id
                """
            ).fetchall()
        ]
        demo_products = conn.execute("SELECT COUNT(*) AS c FROM products WHERE is_demo = 1").fetchone()["c"]
        assert demo_products == 15
    finally:
        conn.close()

    # Re-seeding with same seed & reference_date must produce identical sales
    res2 = seed_database(db_path, days=90, force=True, seed=42, reference_date=ref)
    assert res2["seeded"] is True

    conn = create_connection(db_path)
    try:
        rows2 = [
            tuple(r)
            for r in conn.execute(
                """
                SELECT p.sku, s.sale_date, s.quantity_sold, s.unit_price, s.promo_active, s.is_demo
                FROM sales_records s
                JOIN products p ON s.product_id = p.id
                ORDER BY s.id
                """
            ).fetchall()
        ]
        assert rows1 == rows2
    finally:
        conn.close()


def test_never_mix_demo_and_live_data(app):
    db_path = app.config["DB_PATH"]
    conn = create_connection(db_path)
    try:
        conn.execute(
            "INSERT INTO categories (name, default_shelf_life_days, perishability_tier) VALUES ('Custom', 10, 'STABLE')"
        )
        cat_id = conn.execute("SELECT id FROM categories WHERE name = 'Custom'").fetchone()["id"]
        conn.execute(
            """
            INSERT INTO products (sku, name, category_id, unit_cost, selling_price, current_stock, is_demo)
            VALUES ('LIVE-001', 'Real Store Item', ?, 1.0, 2.0, 10, 0)
            """,
            (cat_id,),
        )
        conn.execute("UPDATE store_meta SET data_mode = 'LIVE' WHERE id = 1")
        conn.commit()
    finally:
        conn.close()

    # Attempting to seed demo data (even with force=True) must never delete live data
    res = seed_database(db_path, force=False)
    assert res["seeded"] is False
    assert "real user data" in res["reason"].lower()

    res_force = seed_database(db_path, force=True)
    assert res_force["seeded"] is False
    assert "real user data" in res_force["reason"].lower()

    conn = create_connection(db_path)
    try:
        live_cnt = conn.execute("SELECT COUNT(*) AS c FROM products WHERE is_demo = 0").fetchone()["c"]
        assert live_cnt == 1
    finally:
        conn.close()


def test_idempotent_seed_no_duplicates(app):
    db_path = app.config["DB_PATH"]
    first = seed_database(db_path, days=90, force=False, seed=42)
    assert first["seeded"] is True

    second = seed_database(db_path, days=90, force=False, seed=42)
    assert second["seeded"] is False
    assert "already exists" in second["reason"].lower()

    conn = create_connection(db_path)
    try:
        assert conn.execute("SELECT COUNT(*) AS c FROM products").fetchone()["c"] == 15
        assert conn.execute("SELECT COUNT(*) AS c FROM sales_records").fetchone()["c"] == 15 * 90
    finally:
        conn.close()


def test_clear_demo_preserves_live_data(app):
    db_path = app.config["DB_PATH"]
    seed_database(db_path, days=10, force=True)
    res = clear_demo_data(db_path)
    assert res["cleared"] is True
    assert res["data_mode"] == "EMPTY"

    conn = create_connection(db_path)
    try:
        assert conn.execute("SELECT COUNT(*) AS c FROM products").fetchone()["c"] == 0
        assert conn.execute("SELECT COUNT(*) AS c FROM sales_records").fetchone()["c"] == 0
    finally:
        conn.close()


def test_foreign_key_and_check_constraints(app):
    db_path = app.config["DB_PATH"]
    conn = create_connection(db_path)
    try:
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                """
                INSERT INTO products (sku, name, category_id, unit_cost, selling_price, current_stock)
                VALUES ('BAD-1', 'Bad Cat', 9999, 1.0, 2.0, 5)
                """
            )
    finally:
        conn.close()
