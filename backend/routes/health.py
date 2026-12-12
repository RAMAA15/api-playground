"""Health check endpoints for verifying backend service availability."""

from flask import Blueprint, current_app, jsonify

health_bp = Blueprint("health", __name__, url_prefix="/api")


@health_bp.get("/health")
def get_health():
    """Return service status metadata indicating the Flask backend is running."""
    return (
        jsonify(
            {
                "status": "ok",
                "service": current_app.config.get("APP_NAME", "API Playground"),
                "version": current_app.config.get("APP_VERSION", "0.1.0"),
                "environment": current_app.config.get("FLASK_ENV", "development"),
            }
        ),
        200,
    )
