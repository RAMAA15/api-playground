"""Flask application factory and entry point for API Playground backend."""

from urllib.parse import urlsplit

from flask import Flask, Response, jsonify, make_response, request

from backend.config import Config
from backend.database import init_db
from backend.routes import register_routes


def _is_allowed_origin(origin: str, configured_origins: tuple[str, ...]) -> bool:
    """Allow configured origins or local development http://localhost|127.0.0.1 origins."""
    if not origin:
        return False
    if configured_origins:
        return origin in configured_origins
    try:
        parsed = urlsplit(origin)
    except ValueError:
        return False
    return (
        parsed.scheme in {"http", "https"}
        and (parsed.hostname or "").lower() in {"localhost", "127.0.0.1"}
    )


def create_app(config_class: type[Config] = Config) -> Flask:
    """Create and configure the Flask application instance."""
    flask_app = Flask(__name__)
    flask_app.config.from_object(config_class)

    if flask_app.config.get("INIT_DB_ON_STARTUP", True):
        init_db(flask_app.config.get("DATABASE_PATH"))

    register_routes(flask_app)

    @flask_app.before_request
    def handle_cors_preflight() -> Response | None:
        """Handle CORS preflight OPTIONS requests for /api/* routes safely."""
        if request.method == "OPTIONS" and request.path.startswith("/api/"):
            origin = request.headers.get("Origin", "")
            if _is_allowed_origin(
                origin, flask_app.config.get("CORS_ALLOWED_ORIGINS", ())
            ):
                resp = make_response("", 204)
                resp.headers["Access-Control-Allow-Origin"] = origin
                resp.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
                resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
                resp.headers["Vary"] = "Origin"
                return resp
        return None

    @flask_app.after_request
    def add_cors_headers(response: Response) -> Response:
        """Attach scoped CORS headers for allowed local or configured origins."""
        if request.path.startswith("/api/"):
            origin = request.headers.get("Origin", "")
            if _is_allowed_origin(
                origin, flask_app.config.get("CORS_ALLOWED_ORIGINS", ())
            ):
                response.headers["Access-Control-Allow-Origin"] = origin
                response.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
                response.headers["Access-Control-Allow-Headers"] = "Content-Type"
                response.headers["Vary"] = "Origin"
        return response

    @flask_app.errorhandler(400)
    def handle_bad_request(_error):
        """Return structured JSON for malformed HTTP requests."""
        return jsonify({"error": "Bad request.", "code": "BAD_REQUEST"}), 400

    @flask_app.errorhandler(404)
    def handle_not_found(_error):
        """Return structured JSON for unknown endpoints."""
        return jsonify({"error": "Endpoint not found.", "code": "NOT_FOUND"}), 404

    @flask_app.errorhandler(405)
    def handle_method_not_allowed(_error):
        """Return structured JSON for unsupported HTTP methods on routes."""
        return (
            jsonify({"error": "Method not allowed.", "code": "METHOD_NOT_ALLOWED"}),
            405,
        )

    @flask_app.errorhandler(500)
    def handle_internal_error(_error):
        """Return safe JSON without leaking internal tracebacks."""
        return (
            jsonify({"error": "Internal server error.", "code": "INTERNAL_ERROR"}),
            500,
        )

    return flask_app


app = create_app()

if __name__ == "__main__":
    app.run(
        host=app.config["HOST"],
        port=app.config["PORT"],
        debug=app.config["DEBUG"],
    )
