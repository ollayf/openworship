import base64
import json
import logging
import math
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlsplit

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.features.agents import keys, tools
from app.features.usage import service as usage
from app.settings import get_settings

MAX_BODY = 1024 * 1024
MODERN = "2026-07-28"
LEGACY = ("2025-11-25", "2025-06-18", "2025-03-26")
SUPPORTED = (MODERN, *LEGACY)
ASSUMED = "2025-03-26"
SERVER = {"name": "openworship", "title": "OpenWorship", "version": "1.0.0"}
INSTRUCTIONS = (
    "OpenWorship prepares worship content. Call `guide` first: it explains Items, Sets and the "
    "exact shapes the server accepts. Use `view` to see what exists and to check your work."
)

NO_SIGN_IN = (
    "OpenWorship has no OAuth sign-in for agents: an Agent connects with an Agent key from "
    "Settings, Agent access, sent as 'Authorization: Bearer <key>'."
)

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
HEADER_MISMATCH = -32020
UNSUPPORTED_VERSION = -32022
UNAUTHORIZED = -32001
TOO_MANY_CALLS = -32029
HANDSHAKE = ("initialize", "tools/list")

log = logging.getLogger(__name__)


@dataclass
class Answer:
    status: int
    body: dict[str, Any] | None = None
    headers: dict[str, str] = field(default_factory=dict)

    def encoded(self) -> bytes:
        return b"" if self.body is None else json.dumps(self.body, ensure_ascii=False).encode()


def _error(
    status: int, msg_id: Any, code: int, message: str, data: Any = None, **headers: str
) -> Answer:
    error: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        error["data"] = data
    body: dict[str, Any] = {"jsonrpc": "2.0", "error": error}
    if msg_id is not None:
        body["id"] = msg_id
    return Answer(status, body, dict(headers))


def _result(msg_id: Any, result: dict[str, Any], modern: bool) -> Answer:
    if modern:
        result = {"resultType": "complete", **result}
    return Answer(200, {"jsonrpc": "2.0", "id": msg_id, "result": result})


def origin_allowed(origin: str | None) -> bool:
    if not origin:
        return True
    settings = get_settings()
    if origin.rstrip("/") == settings.public_origin:
        return True
    if settings.mode != "local":
        return False
    try:
        host = urlsplit(origin).hostname or ""
    except ValueError:
        return False
    return host in ("localhost", "127.0.0.1", "::1")


def _decoded(value: str | None) -> str | None:
    if value and value.startswith("=?base64?") and value.endswith("?="):
        try:
            return base64.b64decode(value[9:-2]).decode()
        except ValueError:
            return None
    return value


def _no_constant(name: str) -> Any:
    raise ValueError(f"{name} is not JSON")


def _finite(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"{text} is not a finite number")
    return value


def _is_id(value: Any) -> bool:
    return value is None or (isinstance(value, str | int | float) and not isinstance(value, bool))


def refused_origin() -> Answer:
    return _error(403, None, INVALID_REQUEST, "This origin may not call the agent endpoint")


def too_big() -> Answer:
    return _error(413, None, INVALID_REQUEST, "The request is over 1 MB. Send less in one call.")


def no_sign_in() -> Answer:
    return Answer(404, {"error": "not_found", "error_description": NO_SIGN_IN})


def no_registration(db: Session, authorization: str | None) -> Answer:
    try:
        keys.check(db, authorization)
    except keys.KeyRefused as exc:
        reason = f"{exc.detail}. {NO_SIGN_IN}"
    else:
        reason = NO_SIGN_IN
    return Answer(403, {"error": "access_denied", "error_description": reason})


def _challenge(exc: keys.KeyRefused) -> str:
    if exc.missing:
        return 'Bearer realm="OpenWorship"'
    return f'Bearer realm="OpenWorship", error="invalid_token", error_description="{exc.detail}"'


def _capabilities() -> dict[str, Any]:
    return {"tools": {"listChanged": False}}


def _tool_result(reply: tools.Reply) -> dict[str, Any]:
    return {
        "content": [{"type": "text", "text": reply.text}],
        "structuredContent": reply.data,
        "isError": False,
    }


def _tool_error(message: str, data: dict[str, Any]) -> dict[str, Any]:
    return {
        "content": [{"type": "text", "text": message}],
        "structuredContent": {"error": data},
        "isError": True,
    }


def _call_tool(db: Session, key_auth: str | None, params: dict[str, Any], size: int) -> Any:
    name = params.get("name")
    tool = tools.TOOLS.get(name) if isinstance(name, str) else None
    if tool is None:
        return None
    try:
        key, access = keys.authenticate(db, key_auth)
    except keys.KeyRefused as exc:
        if exc.told is None:
            raise
        said = f"Refused (401, Agent key switched off). {exc.told}"
        return _tool_error(
            said,
            {
                "kind": "switched_off",
                "status": 401,
                "code": "key_switched_off",
                "message": said,
            },
        )
    call = usage.Call(
        user_id=access.user.id,
        kind="agent",
        name=tool.name,
        key_id=key.id,
        workspace_id=access.workspace.id,
    )
    try:
        usage.check(call)
    except HTTPException as exc:
        if exc.status_code != 429:
            raise
        return _limited(exc)
    started = time.monotonic()
    ctx = tools.Context(db=db, access=access, key=key)
    try:
        reply = tool.run(ctx, tools.parse_args(tool, params.get("arguments")))
    except tools.ToolError as exc:
        db.rollback()
        _record(call, started, size, "error", exc.kind, exc.log_message, exc.log_field)
        said = f"{exc.message} (field: {exc.field})" if exc.field else exc.message
        return _tool_error(said, {"kind": exc.kind, "message": exc.message, "field": exc.field})
    except HTTPException as exc:
        db.rollback()
        error = tools._http(exc)
        _record(call, started, size, "error", error.kind, error.log_message, error.log_field)
        return _tool_error(error.message, {"kind": error.kind, "message": error.message})
    except Exception:
        db.rollback()
        log.exception("agent tool %s failed", tool.name)
        message = "Something went wrong on our side. Try again in a moment."
        _record(call, started, size, "error", "internal", message, None)
        return _tool_error(message, {"kind": "internal", "message": message})
    result = _tool_result(reply)
    _record(call, started, size + len(json.dumps(result, ensure_ascii=False).encode()), "ok")
    return result


def _limited(exc: HTTPException) -> dict[str, Any]:
    detail = exc.detail if isinstance(exc.detail, dict) else {}
    retry = int(detail.get("retry_after") or 60)
    message = (
        f"Too many calls (429, rate limited), so nothing was done. Wait {retry} seconds, then "
        "try again: calling again sooner is refused too."
    )
    return _tool_error(
        message,
        {
            "kind": "limited",
            "status": 429,
            "code": "rate_limited",
            "message": message,
            "retry_after": retry,
        },
    )


def _held(db: Session, key_auth: str | None, method: str, size: int) -> None:
    started = time.monotonic()
    key, access = keys.authenticate(db, key_auth)
    call = usage.Call(
        user_id=access.user.id,
        kind="agent",
        name=method,
        key_id=key.id,
        workspace_id=access.workspace.id,
        among=HANDSHAKE,
    )
    usage.check(call)
    _record(call, started, size, "ok")


def _refused(msg_id: Any, exc: HTTPException) -> Answer:
    if isinstance(exc, keys.KeyRefused):
        return _error(
            401, msg_id, UNAUTHORIZED, str(exc.detail), **{"WWW-Authenticate": _challenge(exc)}
        )
    if exc.status_code != 429:
        raise exc
    detail = exc.detail if isinstance(exc.detail, dict) else {"message": str(exc.detail)}
    retry = str(detail.get("retry_after", ""))
    return _error(
        429,
        msg_id,
        TOO_MANY_CALLS,
        str(detail.get("message", "Too many calls. Try again later.")),
        {"retry_after": detail.get("retry_after")},
        **({"Retry-After": retry} if retry else {}),
    )


def _record(
    call: usage.Call,
    started: float,
    size: int,
    outcome: usage.Outcome,
    error_kind: str | None = None,
    error_message: str | None = None,
    error_field: str | None = None,
) -> None:
    usage.record(
        call,
        outcome,
        int((time.monotonic() - started) * 1000),
        size,
        error_kind=error_kind,
        error_message=error_message,
        error_field=error_field,
    )


def handle(
    db: Session,
    raw: bytes,
    headers: dict[str, str],
) -> Answer:
    if not origin_allowed(headers.get("origin")):
        return refused_origin()
    try:
        message = json.loads(raw, parse_constant=_no_constant, parse_float=_finite)
    except (ValueError, RecursionError):
        return _error(400, None, PARSE_ERROR, "The body isn't valid JSON")
    if isinstance(message, list):
        return _error(400, None, INVALID_REQUEST, "Send one JSON-RPC message per request")
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
        return _error(400, None, INVALID_REQUEST, "Not a JSON-RPC 2.0 message")
    method = message.get("method")
    msg_id = message.get("id")
    if not _is_id(msg_id):
        return _error(400, None, INVALID_REQUEST, "id must be a string or a number")
    if not isinstance(method, str):
        return Answer(202)
    if "id" not in message:
        return Answer(202)
    if msg_id is None:
        return _error(400, None, INVALID_REQUEST, "A request's id must be a string or a number")
    params = message.get("params") or {}
    if not isinstance(params, dict):
        return _error(400, msg_id, INVALID_PARAMS, "params must be an object")

    version = headers.get("mcp-protocol-version")
    if method == "initialize":
        try:
            _held(db, headers.get("authorization"), method, len(raw))
        except HTTPException as exc:
            return _refused(msg_id, exc)
        wanted = params.get("protocolVersion")
        chosen = wanted if wanted in LEGACY else LEGACY[0]
        return _result(
            msg_id,
            {
                "protocolVersion": chosen,
                "capabilities": _capabilities(),
                "serverInfo": SERVER,
                "instructions": INSTRUCTIONS,
            },
            modern=False,
        )
    if version is None:
        version = ASSUMED
    if version not in SUPPORTED:
        return _error(
            400,
            msg_id,
            UNSUPPORTED_VERSION,
            "Unsupported protocol version",
            {"supported": list(SUPPORTED), "requested": version},
        )
    modern = version == MODERN
    if modern:
        if headers.get("mcp-method") != method:
            return _error(400, msg_id, HEADER_MISMATCH, "Mcp-Method doesn't match the body")
        if method == "tools/call" and _decoded(headers.get("mcp-name")) != params.get("name"):
            return _error(400, msg_id, HEADER_MISMATCH, "Mcp-Name doesn't match the body")

    if method == "server/discover":
        return _result(
            msg_id,
            {
                "supportedVersions": list(SUPPORTED),
                "capabilities": _capabilities(),
                "instructions": INSTRUCTIONS,
                "_meta": {"io.modelcontextprotocol/serverInfo": SERVER},
            },
            modern,
        )
    if method == "ping":
        return _result(msg_id, {}, modern)
    if method not in ("tools/list", "tools/call"):
        return _error(404 if modern else 200, msg_id, METHOD_NOT_FOUND, f"Unknown method {method}")
    try:
        if method == "tools/list":
            _held(db, headers.get("authorization"), method, len(raw))
            return _result(
                msg_id, {"tools": [tools.describe(t) for t in tools.TOOLS.values()]}, modern
            )
        result = _call_tool(db, headers.get("authorization"), params, len(raw))
    except HTTPException as exc:
        return _refused(msg_id, exc)
    if result is None:
        name = params.get("name")
        shown = name if isinstance(name, str) else "(not a name)"
        return _error(200, msg_id, INVALID_PARAMS, f"Unknown tool: {shown}")
    return _result(msg_id, result, modern)
