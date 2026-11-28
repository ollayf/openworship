import time
from typing import Any

import httpx
import jwt


class SupabaseLiveChannel:
    def __init__(self, url: str, anon_key: str, service_key: str, jwt_secret: str) -> None:
        self._url = url.rstrip("/")
        self._anon_key = anon_key
        self._service_key = service_key
        self._jwt_secret = jwt_secret

    def publish(self, topic: str, event: str, payload: dict[str, Any]) -> None:
        body = {"messages": [{"topic": topic, "event": event, "payload": payload, "private": True}]}
        try:
            httpx.post(
                f"{self._url}/realtime/v1/api/broadcast",
                json=body,
                headers={
                    "apikey": self._service_key,
                    "Authorization": f"Bearer {self._service_key}",
                },
                timeout=5,
            )
        except httpx.HTTPError:
            pass

    def listener_access(self, topic: str) -> dict[str, Any]:
        now = int(time.time())
        token = jwt.encode(
            {
                "sub": "00000000-0000-0000-0000-000000000000",
                "role": "authenticated",
                "aud": "authenticated",
                "ow_listener": True,
                "ow_topic": topic,
                "iat": now,
                "exp": now + 12 * 3600,
            },
            self._jwt_secret,
            algorithm="HS256",
        )
        return {
            "kind": "supabase",
            "url": self._url,
            "anonKey": self._anon_key,
            "topic": topic,
            "token": token,
        }
