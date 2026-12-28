from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from cogs.credits_store import CreditsStore, _amount, _clean_code, _safe
from store_api import StoreAPI, StoreAPIError


class Response:
    def __init__(self, status=200, payload=None):
        self.status = status
        self.payload = payload if payload is not None else {}

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def json(self, **kwargs):
        return self.payload


class Session:
    closed = False

    def __init__(self, response):
        self.response = response
        self.request = Mock(return_value=response)


class StoreAPITests(unittest.IsolatedAsyncioTestCase):
    async def test_profile_uses_contract_auth_and_query(self):
        session = Session(Response(payload={"wallet": {"balance": 21}}))
        api = StoreAPI(base_url="https://example.test/", secret="x" * 40, session=session)
        result = await api.profile(12345)
        self.assertEqual(result["wallet"]["balance"], 21)
        args, kwargs = session.request.call_args
        self.assertEqual(args[:2], ("GET", "https://example.test/api/atlas/bot/store/profile"))
        self.assertEqual(kwargs["params"], {"discord_id": "12345"})
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer " + "x" * 40)

    async def test_redeem_and_earn_payload(self):
        session = Session(Response(payload={"success": True}))
        api = StoreAPI(base_url="https://example.test", secret="s" * 40, session=session)
        await api.redeem(77, "CODE")
        self.assertEqual(session.request.call_args.kwargs["json"], {"discord_id": "77", "code": "CODE"})
        await api.earn(77, "daily", "99887766")
        self.assertEqual(session.request.call_args.kwargs["json"], {
            "discord_id": "77", "kind": "daily", "request_id": "99887766"
        })

    async def test_invalid_kind_and_missing_configuration(self):
        api = StoreAPI(base_url="https://example.test", secret="s" * 40, session=Session(Response()))
        with self.assertRaises(ValueError):
            await api.earn(1, "casino", "123")
        with self.assertRaises(ValueError):
            await api.earn(1, "daily", "not-an-id")
        with self.assertRaises(StoreAPIError) as raised:
            await StoreAPI(base_url="https://example.test", secret="short", session=Session(Response())).profile(1)
        self.assertNotIn("short", str(raised.exception))

    async def test_loopback_validation_uses_exact_parsed_hostname(self):
        for base_url in ("http://localhost.attacker.example", "http://127.0.0.1.attacker.example"):
            with self.subTest(base_url=base_url), self.assertRaises(StoreAPIError):
                await StoreAPI(base_url=base_url, secret="s" * 40, session=Session(Response())).profile(1)
        for base_url in ("http://localhost:3000", "http://127.0.0.1:3000"):
            with self.subTest(base_url=base_url):
                await StoreAPI(base_url=base_url, secret="s" * 40, session=Session(Response())).profile(1)

    async def test_http_errors_are_safe(self):
        secret = "z" * 40
        api = StoreAPI(base_url="https://example.test", secret=secret, session=Session(Response(500, {"secret": secret})))
        with self.assertRaises(StoreAPIError) as raised:
            await api.profile(1)
        self.assertNotIn(secret, str(raised.exception))
        self.assertIn("مؤقت", str(raised.exception))

    async def test_reward_cooldown_is_translated_without_echoing_body(self):
        api = StoreAPI(base_url="https://example.test", secret="s" * 40,
                       session=Session(Response(409, {"error": "reward_cooldown", "retry_after_seconds": 42,
                                                       "message": "private server detail"})))
        with self.assertRaises(StoreAPIError) as raised:
            await api.earn(1, "daily", "123456")
        self.assertIn("42", str(raised.exception))
        self.assertNotIn("private server detail", str(raised.exception))

    async def test_known_subscription_code_requires_website_login_message(self):
        api = StoreAPI(base_url="https://example.test", secret="s" * 40,
                       session=Session(Response(409, {"error": "subscription_code_requires_website_login",
                                                       "message": "do not show this"})))
        with self.assertRaises(StoreAPIError) as raised:
            await api.redeem(1, "SUBSCRIPTION")
        self.assertIn("سجّل الدخول إلى الموقع", str(raised.exception))
        self.assertNotIn("do not show this", str(raised.exception))

    def test_amount_and_display_validation_helpers(self):
        self.assertEqual(_amount({"amount": 1234}), "1,234")
        self.assertIsNone(_amount({"amount": "1234"}))
        self.assertNotIn("@everyone", _safe("@everyone"))
        self.assertEqual(len(_safe("x" * 500)), 180)
        self.assertEqual(_clean_code("  redeem-me "), "redeem-me")
        self.assertIsNone(_clean_code(" \n"))
        self.assertIsNone(_clean_code("x" * 129))

    async def test_user_facing_validation_reply_is_ephemeral(self):
        class ResponseSink:
            def __init__(self):
                self.sent = None

            def is_done(self):
                return False

            async def send_message(self, message, **kwargs):
                self.sent = (message, kwargs)

        class Interaction:
            def __init__(self):
                self.response = ResponseSink()

        interaction = Interaction()
        cog = CreditsStore.__new__(CreditsStore)
        await cog._reply_error(interaction, "كود غير صالح")
        self.assertEqual(interaction.response.sent, ("كود غير صالح", {"ephemeral": True}))


if __name__ == "__main__":
    unittest.main()
