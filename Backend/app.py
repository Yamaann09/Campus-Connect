import os

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client

load_dotenv()

app = Flask(__name__)


@app.get("/health")
def health():
    return jsonify(status="ok"), 200

supabase_url = os.environ.get("SUPABASE_URL")
supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
supabase: Client | None = (
    create_client(supabase_url, supabase_key) if supabase_url and supabase_key else None
)


@app.after_request
def add_cors_headers(response):
    """Allow browser clients from any origin to call this API."""
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return response


@app.route("/api/<path:_path>", methods=["OPTIONS"])
def api_options(_path):
    return "", 204


def database():
    if supabase is None:
        return None, (jsonify(error="Database is not configured"), 503)
    return supabase, None


def api_error(error):
    return jsonify(error="Database request failed", details=getattr(error, "message", str(error))), 500


@app.get("/api/events")
def list_events():
    client, failure = database()
    if failure:
        return failure
    try:
        result = client.table("events").select("*").execute()
        return jsonify(result.data), 200
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    client, failure = database()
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
    client, failure = database()
    if failure:
        return failure

    payload = request.get_json(silent=True) or {}
    user_id = payload.get("user_id")
    event_id = payload.get("event_id")
    if not user_id or not event_id:
        return jsonify(error="user_id and event_id are required"), 400

    try:
        event_result = client.table("events").select("id, capacity, status").eq("id", event_id).limit(1).execute()
        if not event_result.data:
            return jsonify(error="Event not found"), 404

        existing = (
            client.table("registrations")
            .select("id")
            .eq("user_id", user_id)
            .eq("event_id", event_id)
            .limit(1)
            .execute()
        )
        if existing.data:
            return jsonify(error="User is already registered for this event"), 409

        event = event_result.data[0]
        if event.get("status") != "open":
            return jsonify(error="Event is not open for registration"), 409

        registrations = client.table("registrations").select("id").eq("event_id", event_id).execute()
        capacity = event.get("capacity")
        if capacity is not None and len(registrations.data) >= capacity:
            return jsonify(error="Event is at capacity"), 409

        created = (
            client.table("registrations")
            .insert({"user_id": user_id, "event_id": event_id})
            .execute()
        )
        return jsonify(created.data[0] if created.data else {}), 201
    except APIError as error:
        # A concurrent duplicate insert may be rejected by the database constraint.
        if getattr(error, "code", None) == "23505":
            return jsonify(error="User is already registered for this event"), 409
        return api_error(error)


@app.get("/api/me/registrations")
def my_registrations():
    client, failure = database()
    if failure:
        return failure
    user_id = request.args.get("user_id")
    if not user_id:
        return jsonify(error="user_id query parameter is required"), 400
    try:
        result = (
            client.table("registrations")
            .select("*, events(*)")
            .eq("user_id", user_id)
            .execute()
        )
        return jsonify(result.data), 200
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>/registrations")
def event_registrations(event_id):
    client, failure = database()
    if failure:
        return failure
    try:
        event_result = client.table("events").select("id").eq("id", event_id).limit(1).execute()
        if not event_result.data:
            return jsonify(error="Event not found"), 404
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
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "10000")), debug=False)
