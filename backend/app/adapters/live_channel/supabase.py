from typing import Any

import httpx

from app.adapters.supabase_keys import server_headers


class SupabaseLiveChannel:
    def __init__(self, url: str, publishable_key: str, secret_key: str) -> None:
        self._url = url.rstrip("/")
        self._publishable_key = publishable_key
        self._secret_key = secret_key

    def publish(self, topic: str, event: str, payload: dict[str, Any]) -> None:
        body = {"messages": [{"topic": topic, "event": event, "payload": payload, "private": True}]}
        try:
            httpx.post(
                f"{self._url}/realtime/v1/api/broadcast",
                json=body,
                headers=server_headers(self._secret_key),
                timeout=5,
            )
        except httpx.HTTPError:
            pass

    def listener_access(self, topic: str) -> dict[str, Any]:
        return {
            "kind": "supabase",
            "url": self._url,
            "publishableKey": self._publishable_key,
            "topic": topic,
            "grant": "/api/live/listen",
            "checkIn": "/api/live/check-in",
        }
