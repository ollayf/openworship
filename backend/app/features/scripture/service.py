import re

import httpx
from fastapi import HTTPException

from app.settings import get_settings

YOUVERSION = "https://api.youversion.com/v1"
BOLLS = "https://bolls.life"
YV_PATH = re.compile(r"^bibles(/[A-Za-z0-9._-]+){0,4}$")
BOLLS_PATH = re.compile(r"^(get-text/[A-Za-z0-9_-]+/\d{1,3}/\d{1,3}|get-books/[A-Za-z0-9_-]+)/?$")


def _relay(res: httpx.Response) -> tuple[int, bytes, str]:
    return res.status_code, res.content, res.headers.get("content-type", "application/json")


def youversion(path: str, params: dict[str, str], timeout: float = 20) -> tuple[int, bytes, str]:
    if not YV_PATH.match(path):
        raise HTTPException(400, "Not a Bible lookup")
    key = get_settings().youversion_app_key
    if not key:
        raise HTTPException(503, "YouVersion isn't set up on this server (no app key).")
    try:
        res = httpx.get(
            f"{YOUVERSION}/{path}", params=params, headers={"X-YVP-App-Key": key}, timeout=timeout
        )
    except httpx.HTTPError as exc:
        raise HTTPException(502, "Lookup failed. Try again in a moment.") from exc
    return _relay(res)


def bolls(path: str, timeout: float = 20) -> tuple[int, bytes, str]:
    if not BOLLS_PATH.match(path):
        raise HTTPException(400, "Not a Bible lookup")
    if not path.endswith("/"):
        path += "/"
    try:
        res = httpx.get(f"{BOLLS}/{path}", timeout=timeout, follow_redirects=True)
    except httpx.HTTPError as exc:
        raise HTTPException(502, "Lookup failed. Try again in a moment.") from exc
    return _relay(res)


def live_get(
    source: str, path: str, params: dict[str, str], timeout: float = 20
) -> tuple[int, bytes]:
    try:
        found = (
            youversion(path, params, timeout) if source == "youversion" else bolls(path, timeout)
        )
    except HTTPException as exc:
        return exc.status_code, b""
    return found[0], found[1]


def youversion_ready() -> bool:
    return bool(get_settings().youversion_app_key)
