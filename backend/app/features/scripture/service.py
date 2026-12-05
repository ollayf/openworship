import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx
from fastapi import HTTPException

from app.features.scripture import passages, versions
from app.settings import get_settings

log = logging.getLogger(__name__)

YOUVERSION = "https://api.youversion.com/v1"
BOLLS = "https://bolls.life"
YV_PATH = re.compile(r"^bibles(/[A-Za-z0-9._-]+){0,4}$")
BOLLS_PATH = re.compile(r"^(get-text/[A-Za-z0-9_-]+/\d{1,3}/\d{1,3}|get-books/[A-Za-z0-9_-]+)/?$")


READABLE_SECONDS = 86400
RETRY_SECONDS = 300
MAX_PAGES = 60
LIST_SECONDS = 20


def _relay(res: httpx.Response) -> tuple[int, bytes, str]:
    return res.status_code, res.content, res.headers.get("content-type", "application/json")


@dataclass
class _Readable:
    key: str
    ids: frozenset[int] | None
    until: float


_readable: _Readable | None = None


def _read_list(key: str, timeout: float) -> frozenset[int] | None:
    found: set[int] = set()
    token = ""
    until = time.monotonic() + LIST_SECONDS
    for _ in range(MAX_PAGES):
        params = {"language_ranges[]": "*", **({"page_token": token} if token else {})}
        left = until - time.monotonic()
        if left <= 1:
            log.warning("Reading the YouVersion versions this key may read took too long")
            return None
        try:
            res = httpx.get(
                f"{YOUVERSION}/bibles",
                params=params,
                headers={"X-YVP-App-Key": key},
                timeout=min(timeout, left),
            )
            page = res.json() if res.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            page = None
        if not isinstance(page, dict) or not isinstance(page.get("data"), list):
            log.warning("Could not read the YouVersion versions this key may read")
            return None
        for bible in page["data"]:
            if isinstance(bible, dict) and isinstance(bible.get("id"), int):
                found.add(bible["id"])
        token = page.get("next_page_token") or ""
        if not token:
            return frozenset(found) if found else None
    return frozenset(found) if found else None


def readable_youversion(timeout: float = 10) -> frozenset[int] | None:
    global _readable
    key = get_settings().youversion_app_key
    if not key:
        return None
    now = time.monotonic()
    if _readable is not None and _readable.key == key and now < _readable.until:
        return _readable.ids
    ids = _read_list(key, timeout)
    _readable = _Readable(key, ids, now + (READABLE_SECONDS if ids else RETRY_SECONDS))
    return ids


def forget_readable() -> None:
    global _readable
    _readable = None


def _refusal(status: int, path: str) -> HTTPException | None:
    if status == 403:
        return HTTPException(
            403,
            {"message": versions.refused_message(path), "code": "version_unavailable"},
        )
    if status == 401:
        return HTTPException(503, "YouVersion refused this server's key. Pick another version.")
    if status >= 500:
        return HTTPException(502, "Lookup failed. Try again in a moment.")
    return None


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
    refusal = _refusal(res.status_code, path)
    if refusal is not None:
        raise refusal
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


def patiently(fetch: Callable[[], tuple[int, bytes, str]]) -> tuple[int, bytes, str]:
    for pause in passages.RETRY_PAUSES:
        found = fetch()
        if found[0] != 429:
            return found
        time.sleep(pause)
    return fetch()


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
