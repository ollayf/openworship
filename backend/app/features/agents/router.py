import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response
from fastapi.concurrency import run_in_threadpool

from app.access import CurrentUser, Db, membership
from app.features.agents import changes, keys, protocol
from app.features.agents.schemas import (
    AgentChangeOut,
    AgentKeyCreate,
    AgentKeyMade,
    AgentKeyOut,
    GroupAgentKeyOut,
)

router = APIRouter(tags=["agents"])
discovery = APIRouter(include_in_schema=False)


@router.get("/agent-keys", response_model=list[AgentKeyOut])
def list_keys(db: Db, user: CurrentUser) -> list[AgentKeyOut]:
    return keys.mine(db, user)


@router.post("/agent-keys", response_model=AgentKeyMade, status_code=201)
def make_key(body: AgentKeyCreate, db: Db, user: CurrentUser) -> AgentKeyMade:
    return keys.make(db, user, body.workspace_id, body.name)


@router.delete("/agent-keys/{key_id}", status_code=204)
def switch_off(key_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    keys.switch_off(db, user, key_id)


@router.get("/workspaces/{workspace_id}/agent-keys", response_model=list[GroupAgentKeyOut])
def list_group_keys(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> list[GroupAgentKeyOut]:
    return keys.in_group(db, membership(db, user, workspace_id))


@router.get("/agent-changes", response_model=list[AgentChangeOut])
def list_changes(
    db: Db,
    user: CurrentUser,
    workspace_id: uuid.UUID | None = None,
    before: datetime | None = None,
    limit: Annotated[int, Query(ge=1, le=changes.MAX_PAGE)] = changes.PAGE,
    last_id: uuid.UUID | None = None,
) -> list[AgentChangeOut]:
    return changes.recent(db, user, workspace_id, before, limit, last_id)


@router.post("/agent-changes/{change_id}/undo", response_model=AgentChangeOut)
def undo_change(
    change_id: uuid.UUID, db: Db, user: CurrentUser, force: bool = False
) -> AgentChangeOut:
    return changes.undo(db, user, change_id, force)


def _sent(answer: protocol.Answer) -> Response:
    return Response(
        answer.encoded(),
        status_code=answer.status,
        media_type="application/json" if answer.body is not None else None,
        headers={"Cache-Control": "no-store", **answer.headers},
    )


@router.post("/mcp", include_in_schema=False)
async def mcp(request: Request, db: Db) -> Response:
    headers = {k.lower(): v for k, v in request.headers.items()}
    if not protocol.origin_allowed(headers.get("origin")):
        return _sent(protocol.refused_origin())
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > protocol.MAX_BODY:
            return _sent(protocol.too_big())
    return _sent(await run_in_threadpool(protocol.handle, db, bytes(raw), headers))


@router.get("/mcp", include_in_schema=False)
@router.delete("/mcp", include_in_schema=False)
def mcp_other() -> Response:
    return Response(status_code=405, headers={"Allow": "POST"})


@discovery.api_route("/.well-known/{name:path}", methods=["GET", "POST"])
def no_sign_in() -> Response:
    return _sent(protocol.no_sign_in())


@discovery.post("/register")
def no_registration(request: Request, db: Db) -> Response:
    return _sent(protocol.no_registration(db, request.headers.get("authorization")))
