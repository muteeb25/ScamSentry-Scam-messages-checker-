import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException

from app.modules.integrations.whatsapp import router


class WhatsAppRouterTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.session_id = str(uuid4())

    def test_session_identifier_is_required_and_normalized(self):
        self.assertEqual(router.whatsapp_session_id(self.session_id.upper()), self.session_id)
        with self.assertRaises(HTTPException) as raised:
            router.whatsapp_session_id(None)
        self.assertEqual(raised.exception.status_code, 400)

    def test_public_status_never_returns_credentials_or_qr_payloads(self):
        result = router._public_status(json.dumps({
            "status": "connected",
            "connected": True,
            "qr_available": False,
            "qr_revision": 2,
            "connected_at": "2026-12-01T00:00:00Z",
            "stored_credentials": True,
            "sync_unavailable": False,
            "creds": {"private": "credential"},
            "qr": "secret-qr-value",
        }).encode())

        self.assertTrue(result["connected"])
        self.assertNotIn("creds", result)
        self.assertNotIn("qr", result)
        self.assertNotIn("secret-qr-value", json.dumps(result))

    async def test_connect_disconnect_and_clear_are_session_scoped_actions(self):
        response = json.dumps({
            "status": "disconnected",
            "connected": False,
            "qr_available": False,
            "qr_revision": 0,
            "stored_credentials": False,
        }).encode()
        mocked_request = AsyncMock(return_value=(200, response))
        with patch.object(router, "request_service", mocked_request), \
             patch.object(router, "delete_whatsapp_data") as delete_data, \
             patch.object(router, "get_settings", return_value=SimpleNamespace(whatsapp_internal_token="t" * 32)):
            await router.connect_whatsapp(x_session_id=self.session_id)
            await router.disconnect_whatsapp(x_session_id=self.session_id)
            await router.clear_whatsapp_session(x_session_id=self.session_id)

        expected = f"/internal/sessions/{self.session_id}"
        self.assertEqual(mocked_request.await_args_list[0].args, ("POST", f"{expected}/connect"))
        self.assertEqual(mocked_request.await_args_list[1].args, ("POST", f"{expected}/disconnect"))
        self.assertEqual(mocked_request.await_args_list[2].args, ("DELETE", f"{expected}/session"))
        delete_data.assert_called_once_with(self.session_id)


if __name__ == "__main__":
    unittest.main()
