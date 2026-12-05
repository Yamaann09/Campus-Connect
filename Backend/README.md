# Campus Connect API

## Configuration

Create `Backend/.env` with the Supabase project URL and publishable key:

```dotenv
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Keep this file local. It is ignored by Git. Protected API requests also need a
Supabase Auth access token in the `Authorization: Bearer <token>` header.

## Run locally

From the repository root:

```bash
cd Backend
python -m pip install -r requirements.txt
PORT=5001 python app.py
```

Open `http://127.0.0.1:5001/health` to check that the server is running. If you
already have a virtual environment at the repository root, use
`../venv/bin/pip install -r requirements.txt` and
`PORT=5001 ../venv/bin/python app.py` instead.

## Routes

| Method | Route | Access |
| --- | --- | --- |
| GET | `/health` | Public health check |
| GET | `/api/events` | Public event list |
| GET | `/api/events/{event_id}` | Public event details |
| POST | `/api/registrations` | Authenticated user; JSON body: `{"event_id":"..."}` |
| GET | `/api/me/registrations` | Authenticated user; identity comes from the token |
| GET | `/api/events/{event_id}/registrations` | The event's authenticated organizer |

The API uses the Supabase Auth user ID for registrations. It does not trust a
client-supplied `user_id`. The `public.users.id` profile must match the Supabase
Auth user ID if `registrations.user_id` has a foreign key to that table.

## Supabase setup

Run [`supabase_migration.sql`](supabase_migration.sql) once in the Supabase SQL
Editor. It creates the atomic registration function and a unique index so two
simultaneous requests cannot overfill an event or register the same user twice.

Enable appropriate Row Level Security policies in Supabase: event reads must
allow the intended public access; users can read their own registrations; and an
organizer can read registrations and attendee profile fields only for events
they own. The API also checks event ownership before returning attendees.

## Render

The repository-root `render.yaml` sets the service root to `Backend`. For an
existing Render service created manually, set its **Root Directory** to
`Backend`, use `pip install -r requirements.txt` as the build command and
`gunicorn app:app` as the start command, and configure `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` in the service environment.
