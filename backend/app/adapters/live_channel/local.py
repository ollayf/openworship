import asyncio
import json
from collections import defaultdict
from typing import Any

from fastapi import WebSocket


class LocalLiveChannel:
    def __init__(self) -> None:
        self._listeners: dict[str, set[WebSocket]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def listen(self, topic: str, ws: WebSocket) -> None:
        await ws.accept()
        self._loop = asyncio.get_running_loop()
        self._listeners[topic].add(ws)
        try:
            while True:
                await ws.receive_text()
        except Exception:
            pass
        finally:
            self._listeners[topic].discard(ws)

    def listener_count(self, topic: str) -> int:
        return len(self._listeners.get(topic, ()))

    async def _send(self, topic: str, message: str) -> None:
        for ws in list(self._listeners.get(topic, ())):
            try:
                await ws.send_text(message)
            except Exception:
                self._listeners[topic].discard(ws)

    def publish(self, topic: str, event: str, payload: dict[str, Any]) -> None:
        if not self._listeners.get(topic) or self._loop is None:
            return
        message = json.dumps({"event": event, "payload": payload}, default=str)
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is self._loop:
            self._loop.create_task(self._send(topic, message))
        else:
            asyncio.run_coroutine_threadsafe(self._send(topic, message), self._loop)

    def listener_access(self, topic: str) -> dict[str, Any]:
        return {"kind": "local", "path": "/api/live-channel", "topic": topic}
