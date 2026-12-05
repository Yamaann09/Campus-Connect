import unittest

import app as campus_app


class ApiRouteTests(unittest.TestCase):
    def setUp(self):
        campus_app.app.config.update(TESTING=True)
        self.client = campus_app.app.test_client()

    def test_health_is_public(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"status": "ok"})

    def test_unknown_route_returns_404(self):
        response = self.client.get("/api/not-a-route")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.get_json(), {"error": "Route not found"})

        response = self.client.get("/not-a-route")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.get_json(), {"error": "Route not found"})

    def test_event_detail_rejects_malformed_uuid(self):
        response = self.client.get("/api/events/not-a-uuid")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.get_json(), {"error": "event_id must be a UUID"})

    def test_private_routes_require_bearer_token(self):
        responses = [
            self.client.get("/api/me/registrations"),
            self.client.get(
                "/api/events/00000000-0000-4000-8000-000000000001/registrations"
            ),
            self.client.post(
                "/api/registrations",
                json={"event_id": "00000000-0000-4000-8000-000000000001"},
            ),
        ]
        for response in responses:
            with self.subTest(path=response.request.path):
                self.assertEqual(response.status_code, 401)
                self.assertIn("Bearer", response.get_json()["error"])

    def test_options_preflight_is_allowed(self):
        response = self.client.options("/api/registrations")
        # Flask's automatic OPTIONS handler may return 200 for a known POST route.
        self.assertIn(response.status_code, (200, 204))
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "*")
        self.assertIn("Authorization", response.headers["Access-Control-Allow-Headers"])


if __name__ == "__main__":
    unittest.main()
