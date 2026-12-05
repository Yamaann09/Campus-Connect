import os
from uuid import UUID

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, ClientOptions, create_client
from supabase_auth.errors import AuthError

load_dotenv()

app = Flask(__name__)

supabase_url = os.environ.get("SUPABASE_URL")
supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
supabase: Client | None = (
    create_client(supabase_url, supabase_key) if supabase_url and supabase_key else None
)


@app.after_request
def add_cors_headers(response):
    """Allow browser clients to call the API with Supabase access tokens."""
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    return response


@app.route("/api/<path:_path>", methods=["GET", "POST", "OPTIONS"])
def unknown_api_route(_path):
    if request.method == "OPTIONS":
        return "", 204
    return jsonify(error="Route not found"), 404


@app.errorhandler(405)
def method_not_allowed(error):
    response = jsonify(error="Method not allowed", allowed=error.valid_methods or [])
    response.status_code = 405
    return response


@app.errorhandler(404)
def route_not_found(error):
    """Keep unknown routes as real 404 responses instead of successful JSON."""
    return jsonify(error="Route not found"), error.code or 404


@app.get("/health")
def health():
    return jsonify(status="ok"), 200


def database(require_auth=False):
    """Return a Supabase client carrying the caller's verified JWT, if present."""
    if supabase is None:
        return None, None, (jsonify(error="Database is not configured"), 503)

    authorization = request.headers.get("Authorization", "")
    scheme, separator, token = authorization.partition(" ")
    token = token.strip()
    if not separator or scheme.lower() != "bearer" or not token:
        if require_auth:
            return None, None, (jsonify(error="A valid Bearer access token is required"), 401)
        return supabase, None, None

    try:
        client = create_client(
            supabase_url,
            supabase_key,
            options=ClientOptions(headers={"Authorization": f"Bearer {token}"}),
        )
        auth_response = client.auth.get_user(token)
    except AuthError:
        return None, None, (jsonify(error="Access token is invalid or expired"), 401)
    except Exception:
        app.logger.exception("Supabase authentication service is unavailable")
        return None, None, (jsonify(error="Authentication service is unavailable"), 503)

    user = getattr(auth_response, "user", None)
    if user is None:
        return None, None, (jsonify(error="Access token is invalid or expired"), 401)
    return client, user, None


def valid_uuid(value):
    try:
        UUID(str(value))
        return True
    except (TypeError, ValueError, AttributeError):
        return False


def api_error(error):
    code = getattr(error, "code", None)
    app.logger.error("Supabase request failed (code=%s)", code)
    if code == "42501":
        return jsonify(error="You do not have permission to perform this action"), 403
    return jsonify(error="Database request failed"), 500


def authenticated_database():
    client, user, failure = database(require_auth=True)
    if failure:
        return None, None, failure
    return client, user, None


@app.get("/api/events")
def list_events():
    client, _user, failure = database()
    if failure:
        return failure
    try:
        result = client.table("events").select("*").execute()
        return jsonify(result.data), 200
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    if not valid_uuid(event_id):
        return jsonify(error="event_id must be a UUID"), 400
    client, _user, failure = database()
    if failure:
        return failure
    try:
        result = client.table("events").select("*").eq("id", event_id).limit(1).execute()
        if not result.data:
            return jsonify(error="Event not found"), 404
        return jsonify(result.data[0]), 200
    except APIError as error:
        return api_error(error)


@app.post("/api/registrations")
def create_registration():
    client, user, failure = authenticated_database()
    if failure:
        return failure

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="A JSON object is required"), 400
    event_id = payload.get("event_id")
    if not valid_uuid(event_id):
        return jsonify(error="event_id must be a UUID"), 400

    # Accept a matching legacy user_id field, but never trust it to identify the caller.
    supplied_user_id = payload.get("user_id")
    if supplied_user_id and supplied_user_id != user.id:
        return jsonify(error="user_id does not match the authenticated user"), 403

    try:
        created = client.rpc(
            "register_for_event", {"p_event_id": event_id}
        ).execute()
        outcome = created.data
        if isinstance(outcome, list) and outcome:
            outcome = outcome[0]
        if not isinstance(outcome, dict):
            app.logger.error("register_for_event returned an unexpected response")
            return jsonify(error="Registration could not be completed"), 500

        errors = {
            "unauthenticated": ("A valid Bearer access token is required", 401),
            "event_not_found": ("Event not found", 404),
            "event_closed": ("Event is not open for registration", 409),
            "event_full": ("Event is at capacity", 409),
            "already_registered": ("User is already registered for this event", 409),
        }
        if outcome.get("error") in errors:
            message, status = errors[outcome["error"]]
            return jsonify(error=message), status
        return jsonify(outcome.get("registration", {})), 201
    except APIError as error:
        if getattr(error, "code", None) == "23505":
            return jsonify(error="User is already registered for this event"), 409
        if getattr(error, "code", None) == "23503":
            return jsonify(error="Your account profile is missing from the users table"), 409
        return api_error(error)


@app.get("/api/me/registrations")
def my_registrations():
    client, user, failure = authenticated_database()
    if failure:
        return failure
    try:
        result = (
            client.table("registrations")
            .select("*, events(*)")
            .eq("user_id", user.id)
            .execute()
        )
        return jsonify(result.data), 200
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>/registrations")
def event_registrations(event_id):
    if not valid_uuid(event_id):
        return jsonify(error="event_id must be a UUID"), 400
    client, user, failure = authenticated_database()
    if failure:
        return failure
    try:
        event_result = (
            client.table("events")
            .select("id, organizer_id")
            .eq("id", event_id)
            .limit(1)
            .execute()
        )
        if not event_result.data:
            return jsonify(error="Event not found"), 404
        if event_result.data[0].get("organizer_id") != user.id:
            return jsonify(error="Only the event organizer can view attendees"), 403

        result = (
            client.table("registrations")
            .select("*, users(id, email, role)")
            .eq("event_id", event_id)
            .execute()
        )
        return jsonify(result.data), 200
    except APIError as error:
        return api_error(error)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
