from __future__ import annotations

import os
from typing import Any
from urllib.parse import urlsplit

import aiohttp


class StoreAPIError(Exception):
    """Safe-to-display central store API error; never contains credentials or response bodies."""


class StoreAPI:
    def __init__(self, *, base_url: str | None = None, secret: str | None = None,
                 session: aiohttp.ClientSession | None = None, timeout: float = 12.0) -> None:
        self.base_url = (base_url if base_url is not None else os.getenv("ATLAS_SITE_URL", "")).strip().rstrip("/")
        self.secret = (secret if secret is not None else os.getenv("ATLAS_SYNC_SECRET", "")).strip()
        self.timeout = aiohttp.ClientTimeout(total=timeout)
        self.session = session
        self._owns_session = session is None

    async def close(self) -> None:
        if self._owns_session and self.session and not self.session.closed:
            await self.session.close()

    def _validate(self) -> None:
        try:
            parsed = urlsplit(self.base_url)
            hostname = parsed.hostname
            _ = parsed.port  # Force validation of malformed ports.
        except ValueError:
            hostname = None
            parsed = None
        local_http = bool(parsed and parsed.scheme == "http" and hostname in {"localhost", "127.0.0.1", "::1"})
        secure_remote = bool(parsed and parsed.scheme == "https" and hostname)
        if not (local_http or secure_remote) or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise StoreAPIError("خدمة المتجر غير مهيأة: تحقق من ATLAS_SITE_URL.")
        if len(self.secret) < 32:
            raise StoreAPIError("خدمة المتجر غير مهيأة: تحقق من ATLAS_SYNC_SECRET.")

    @staticmethod
    def _known_error(data: dict[str, Any], status: int, path: str) -> StoreAPIError | None:
        # Only use stable machine-readable values; never expose server text or response bodies.
        code = data.get("error") or data.get("code")
        if isinstance(code, dict):
            code = code.get("code") or code.get("kind")
        if not isinstance(code, str):
            return None
        code = code.strip().lower()
        if status == 409 and code == "reward_cooldown":
            seconds = data.get("retry_after_seconds")
            if isinstance(seconds, (int, float)) and not isinstance(seconds, bool) and seconds >= 0:
                return StoreAPIError(f"لقد استلمت هذه المكافأة مؤخراً؛ أعد المحاولة بعد {max(1, int(seconds))} ثانية.")
            return StoreAPIError("لقد استلمت هذه المكافأة مؤخراً؛ أعد المحاولة لاحقاً.")
        if path.endswith("/redeem") and code in {
            "subscription_code_requires_website_login",
            "subscription_requires_website_login",
            "website_login_required",
        }:
            return StoreAPIError("هذا رمز اشتراك معروف؛ سجّل الدخول إلى الموقع لاسترداده.")
        return None

    async def _request(self, method: str, path: str, *, params: dict[str, str] | None = None,
                       payload: dict[str, Any] | None = None) -> dict[str, Any]:
        self._validate()
        if self.session is None:
            self.session = aiohttp.ClientSession(timeout=self.timeout)
        headers = {"Authorization": f"Bearer {self.secret}"}
        try:
            async with self.session.request(method, f"{self.base_url}{path}", params=params,
                                            json=payload, headers=headers, timeout=self.timeout) as response:
                data: dict[str, Any] | None = None
                if response.status < 200 or response.status >= 300:
                    try:
                        body = await response.json(content_type=None)
                        if isinstance(body, dict):
                            data = body
                    except (ValueError, aiohttp.ContentTypeError):
                        pass
                    known = self._known_error(data or {}, response.status, path)
                    if known:
                        raise known
                if response.status == 401 or response.status == 403:
                    raise StoreAPIError("تعذر التحقق من اتصال المتجر. أبلغ إدارة البوت.")
                if response.status == 404:
                    raise StoreAPIError("الخدمة المطلوبة غير متاحة على الموقع حالياً.")
                if response.status == 429:
                    raise StoreAPIError("الطلبات كثيرة؛ انتظر قليلاً ثم أعد المحاولة.")
                if response.status >= 500:
                    raise StoreAPIError("المتجر يواجه عطلاً مؤقتاً؛ حاول لاحقاً.")
                if response.status < 200 or response.status >= 300:
                    raise StoreAPIError("تعذر تنفيذ الطلب؛ تحقق من البيانات وحاول مجدداً.")
                try:
                    data = await response.json(content_type=None)
                except (ValueError, aiohttp.ContentTypeError) as exc:
                    raise StoreAPIError("أعاد المتجر استجابة غير مفهومة؛ حاول لاحقاً.") from exc
                if not isinstance(data, dict):
                    raise StoreAPIError("أعاد المتجر استجابة غير مفهومة؛ حاول لاحقاً.")
                if data.get("ok") is False or data.get("success") is False:
                    known = self._known_error(data, response.status, path)
                    if known:
                        raise known
                    raise StoreAPIError("لم يقبل المتجر الطلب. تحقق من الرمز أو حاول لاحقاً.")
                return data
        except StoreAPIError:
            raise
        except (aiohttp.ClientError, TimeoutError) as exc:
            raise StoreAPIError("تعذر الاتصال بالمتجر الآن؛ حاول بعد قليل.") from exc

    async def profile(self, discord_id: int) -> dict[str, Any]:
        return await self._request("GET", "/api/atlas/bot/store/profile", params={"discord_id": str(discord_id)})

    async def redeem(self, discord_id: int, code: str) -> dict[str, Any]:
        return await self._request("POST", "/api/atlas/bot/store/redeem",
                                   payload={"discord_id": str(discord_id), "code": code})

    async def earn(self, discord_id: int, kind: str, request_id: str) -> dict[str, Any]:
        if kind not in {"daily", "work"}:
            raise ValueError("Unsupported earn kind")
        if not isinstance(request_id, str) or not request_id.isdigit():
            raise ValueError("request_id must be a numeric Discord interaction ID string")
        return await self._request("POST", "/api/atlas/bot/store/earn",
                                   payload={"discord_id": str(discord_id), "kind": kind, "request_id": request_id})
