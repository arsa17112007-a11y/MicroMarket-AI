import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent
DATA_DIR = PROJECT_ROOT / "data"
ML_ARTIFACTS_DIR = BASE_DIR / "ml_artifacts"


class Config:
    DB_PATH = str(Path(os.environ.get("MICROMARKET_DB_PATH", str(DATA_DIR / "micromarket.db"))).resolve())
    ML_ARTIFACTS_PATH = str(Path(os.environ.get("MICROMARKET_ML_DIR", str(ML_ARTIFACTS_DIR))).resolve())
    CORS_ORIGINS = [
        origin.strip()
        for origin in os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
        if origin.strip()
    ]
    AUTO_BOOTSTRAP_DEMO = os.environ.get("AUTO_BOOTSTRAP_DEMO", "false").lower() == "true"
    DEFAULT_SERVICE_LEVEL_Z = 1.65  # 95% service level
    REVIEW_PERIOD_DAYS = 7
