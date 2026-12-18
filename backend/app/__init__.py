from flask import Flask, jsonify, request
from flask_cors import CORS

from app.config import Config
from app.db.connection import get_db, init_db
from app.db.seed import clear_demo_data, seed_database
from app.errors import register_error_handlers


def create_app(config_overrides: dict | None = None) -> Flask:
    app = Flask(__name__)
    app.config.from_object(Config)
    if config_overrides:
        app.config.update(config_overrides)

    CORS(app, resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}})
    register_error_handlers(app)

    init_db(app.config["DB_PATH"])

    from app.routes.dashboard import dashboard_bp
    from app.routes.explain import explain_bp
    from app.routes.forecasts import forecasts_bp
    from app.routes.inventory import inventory_bp
    from app.routes.products import products_bp
    from app.routes.sales import sales_bp
    from app.routes.simulator import simulator_bp

    app.register_blueprint(dashboard_bp)
    app.register_blueprint(products_bp)
    app.register_blueprint(sales_bp)
    app.register_blueprint(forecasts_bp)
    app.register_blueprint(inventory_bp)
    app.register_blueprint(explain_bp)
    app.register_blueprint(simulator_bp)

    @app.get("/api/v1/health")
    def health():
        with get_db() as conn:
            meta = conn.execute(
                "SELECT store_name, data_mode, demo_label, updated_at FROM store_meta WHERE id = 1"
            ).fetchone()
        return jsonify(
            {
                "status": "ok",
                "store_name": meta["store_name"] if meta else "MicroMarket Store #1",
                "data_mode": meta["data_mode"] if meta else "EMPTY",
                "demo_label": meta["demo_label"] if meta else "",
                "updated_at": meta["updated_at"] if meta else "",
            }
        )

    @app.post("/api/v1/system/seed-demo")
    def seed_demo():
        payload = request.get_json(silent=True) or {}
        force = bool(payload.get("force", False))
        days = int(payload.get("days", 90))
        seed = int(payload.get("seed", 42))
        result = seed_database(app.config["DB_PATH"], days=days, force=force, seed=seed)
        status = 200 if result.get("seeded") else 409
        return jsonify(result), status

    @app.post("/api/v1/system/clear-demo")
    def clear_demo():
        result = clear_demo_data(app.config["DB_PATH"])
        return jsonify(result), 200

    return app
