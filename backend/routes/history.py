"""REST endpoints for reading and deleting persisted API request history."""

from flask import Blueprint, jsonify, request

from backend.services.history_service import (
    get_history_detail,
    get_history_page,
    remove_history_entry,
)
from backend.utils.errors import ApiPlaygroundError

history_bp = Blueprint("history", __name__, url_prefix="/api")


@history_bp.get("/history")
def list_history():
    """Return paginated, optionally filtered request history entries."""
    try:
        result = get_history_page(request.args)
        return jsonify(result), 200
    except ApiPlaygroundError as exc:
        return jsonify({"error": exc.message, "code": exc.error_code}), exc.status_code


@history_bp.get("/history/<raw_id>")
def get_history_item(raw_id: str):
    """Return a single request history entry by ID."""
    try:
        item = get_history_detail(raw_id)
        return jsonify(item), 200
    except ApiPlaygroundError as exc:
        return jsonify({"error": exc.message, "code": exc.error_code}), exc.status_code


@history_bp.delete("/history/<raw_id>")
def delete_history_item(raw_id: str):
    """Delete a single request history entry by ID."""
    try:
        outcome = remove_history_entry(raw_id)
        return jsonify(outcome), 200
    except ApiPlaygroundError as exc:
        return jsonify({"error": exc.message, "code": exc.error_code}), exc.status_code
