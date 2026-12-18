import pytest
from app import create_app


@pytest.fixture
def app(tmp_path):
    db_path = tmp_path / "test_micromarket.db"
    ml_dir = tmp_path / "ml_artifacts"
    application = create_app(
        {
            "TESTING": True,
            "DB_PATH": str(db_path),
            "ML_ARTIFACTS_PATH": str(ml_dir),
        }
    )
    return application


@pytest.fixture
def client(app):
    return app.test_client()
