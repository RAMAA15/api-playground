"""Route blueprint registration for the API Playground backend."""

from flask import Flask

from backend.routes.execute import execute_bp
from backend.routes.frontend import frontend_bp
from backend.routes.health import health_bp
from backend.routes.history import history_bp


def register_routes(app: Flask) -> None:
    """Register all API and frontend route blueprints on the Flask application."""
    app.register_blueprint(health_bp)
    app.register_blueprint(execute_bp)
    app.register_blueprint(history_bp)
    app.register_blueprint(frontend_bp)
