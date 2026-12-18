from pathlib import Path
import joblib


def save_model_bundle(artifacts_dir: str, bundle: dict, filename: str = "demand_model.joblib") -> str:
    path = Path(artifacts_dir)
    path.mkdir(parents=True, exist_ok=True)
    target = path / filename
    joblib.dump(bundle, target)
    return str(target)


def load_model_bundle(artifacts_dir: str, filename: str = "demand_model.joblib") -> dict | None:
    target = Path(artifacts_dir) / filename
    if not target.exists():
        return None
    return joblib.load(target)
