from flask import Blueprint, jsonify, request
from app.services import simulator_service

simulator_bp = Blueprint("simulator", __name__, url_prefix="/api/v1/simulate")


@simulator_bp.post("")
def simulate():
    payload = request.get_json(silent=True) or {}
    return jsonify(simulator_service.run_what_if_simulation(payload))
