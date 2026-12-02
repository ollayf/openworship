import base64
import hashlib
import hmac
import re
import time
import uuid
from typing import Literal

from app.errors import not_found
from app.settings import get_settings

Kind = Literal["item", "set"]
LIFETIME = 3600
TOKEN = re.compile(r"([is])([0-9a-f]{32})([0-9]{10})([A-Za-z0-9_-]{24})")


def _signature(letter: str, target: uuid.UUID, expires: int) -> str:
    secret = get_settings().resolved_media_link_secret.encode()
    message = f"preview:{letter}:{target.hex}:{expires}".encode()
    mac = hmac.new(secret, message, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac[:18]).decode().rstrip("=")


def sign(kind: Kind, target: uuid.UUID, now: float | None = None) -> str:
    letter = kind[0]
    expires = int(time.time() if now is None else now) + LIFETIME
    return f"{letter}{target.hex}{expires:010d}{_signature(letter, target, expires)}"


def url(kind: Kind, target: uuid.UUID) -> str:
    return f"{get_settings().public_origin}/preview/{sign(kind, target)}"


def verify(token: str, now: float | None = None) -> tuple[Kind, uuid.UUID, int]:
    found = TOKEN.fullmatch(token)
    if not found:
        raise not_found("This Preview link isn't valid")
    letter, hex_id, expires_text, signature = found.groups()
    target = uuid.UUID(hex_id)
    expires = int(expires_text)
    if not hmac.compare_digest(_signature(letter, target, expires), signature):
        raise not_found("This Preview link isn't valid")
    if expires <= (time.time() if now is None else now):
        raise not_found("This Preview link has expired. Ask for a new one.")
    return ("item" if letter == "i" else "set"), target, expires
