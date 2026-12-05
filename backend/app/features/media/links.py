import base64
import hashlib
import hmac
import re
import time
import uuid
from collections.abc import Callable
from typing import Any

from app.settings import get_settings

PREFIX = "/api/media/files/"
WINDOW = 6 * 3600
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
KEY = re.compile(rf"\A{UUID}/{UUID}\.[a-z0-9]{{2,5}}\Z")


def key_of(value: str) -> str | None:
    at = value.find(PREFIX)
    if at < 0:
        return None
    key = re.split(r"[?#]", value[at + len(PREFIX) :], maxsplit=1)[0]
    return key if KEY.match(key) else None


def workspace_of(key: str) -> uuid.UUID:
    return uuid.UUID(key.split("/", 1)[0])


def _signature(key: str, expires: int) -> str:
    secret = get_settings().resolved_media_link_secret.encode()
    mac = hmac.new(secret, f"{key}:{expires}".encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac[:16]).decode().rstrip("=")


def expiry(now: float | None = None) -> int:
    now = time.time() if now is None else now
    return (int(now) // WINDOW + 1) * WINDOW + get_settings().media_link_hours * 3600


def sign(key: str, now: float | None = None, expires: int | None = None) -> str:
    expires = expiry(now) if expires is None else expires
    return f"{PREFIX}{key}?e={expires}&s={_signature(key, expires)}"


def verify(key: str, expires: int, signature: str, now: float | None = None) -> bool:
    now = time.time() if now is None else now
    if expires <= now:
        return False
    return hmac.compare_digest(_signature(key, expires), signature)


def _walk(value: Any, change: Callable[[str], str]) -> Any:
    if isinstance(value, str):
        return change(value)
    if isinstance(value, dict):
        return {k: _walk(v, change) for k, v in value.items()}
    if isinstance(value, list):
        return [_walk(v, change) for v in value]
    return value


def _per_key(value: Any, change: Callable[[str], str]) -> Any:
    def one(text: str) -> str:
        key = key_of(text)
        return text if key is None else change(key)

    return _walk(value, one)


def plain(value: Any) -> Any:
    return _per_key(value, lambda key: PREFIX + key)


def signed(value: Any, workspace_id: uuid.UUID, expires: int | None = None) -> Any:
    return _per_key(
        value,
        lambda key: (
            sign(key, expires=expires) if workspace_of(key) == workspace_id else PREFIX + key
        ),
    )


def renamed(value: Any, names: dict[str, str]) -> Any:
    return _per_key(value, lambda key: PREFIX + names.get(key, key))


def keys_in(value: Any) -> set[str]:
    found: set[str] = set()

    def note(key: str) -> str:
        found.add(key)
        return key

    _per_key(value, note)
    return found
