"""Execution endpoint for running validated outbound API requests."""

from flask import Blueprint, jsonify, request

from backend.services.history_service import record_execution_history
from backend.services.request_executor import execute_request
from backend.utils.errors import ApiPlaygroundError
from backend.utils.validators import validate_execution_payload

execute_bp = Blueprint("execute", __name__, url_prefix="/api")


@execute_bp.post("/execute")
def execute_api_request():
    """Validate an incoming API test specification, execute it, and record history."""
    payload = request.get_json(silent=True)
    if payload is None:
        return (
            jsonify(
                {
                    "error": "Request body must be valid JSON.",
                    "code": "INVALID_JSON_PAYLOAD",
                }
            ),
            400,
        )

    try:
        normalized_request = validate_execution_payload(payload)
    except ApiPlaygroundError as exc:
        return jsonify({"error": exc.message, "code": exc.error_code}), exc.status_code

    try:
        result = execute_request(normalized_request)
        saved_entry = record_execution_history(
            normalized_request, response_data=result
        )
        return jsonify({**result, "historyId": saved_entry["id"]}), 200
    except ApiPlaygroundError as exc:
        record_execution_history(normalized_request, error=exc)
        return jsonify({"error": exc.message, "code": exc.error_code}), exc.status_code
