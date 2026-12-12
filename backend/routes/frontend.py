"""Static frontend serving routes for same-origin API Playground hosting."""

from pathlib import Path

from flask import Blueprint, abort, current_app, send_from_directory

frontend_bp = Blueprint("frontend", __name__)


def _get_frontend_dir() -> Path:
    """Resolve and verify the configured frontend directory."""
    frontend_dir = current_app.config.get("FRONTEND_DIR")
    if isinstance(frontend_dir, Path):
        return frontend_dir
    return Path(str(frontend_dir))


@frontend_bp.get("/")
def serve_index():
    """Serve frontend/index.html at the root URL."""
    frontend_dir = _get_frontend_dir()
    if not (frontend_dir / "index.html").is_file():
        abort(404)
    return send_from_directory(frontend_dir, "index.html")


@frontend_bp.get("/<path:asset_path>")
def serve_frontend_asset(asset_path: str):
    """Serve CSS, JS, and static assets from frontend/ without exposing /api paths."""
    if asset_path == "api" or asset_path.startswith("api/"):
        abort(404)
    frontend_dir = _get_frontend_dir()
    if not frontend_dir.is_dir():
        abort(404)
    return send_from_directory(frontend_dir, asset_path)
