import uuid

from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool

from app.access import CurrentUser, Db
from app.features.agents import keys, protocol
from app.features.agents.schemas import AgentKeyCreate, AgentKeyMade, AgentKeyOut

router = APIRouter(tags=["agents"])


@router.get("/agent-keys", response_model=list[AgentKeyOut])
def list_keys(db: Db, user: CurrentUser) -> list[AgentKeyOut]:
    return keys.mine(db, user)


@router.post("/agent-keys", response_model=AgentKeyMade, status_code=201)
def make_key(body: AgentKeyCreate, db: Db, user: CurrentUser) -> AgentKeyMade:
    return keys.make(db, user, body.workspace_id, body.name)


@router.delete("/agent-keys/{key_id}", status_code=204)
def switch_off(key_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    keys.switch_off(db, user, key_id)


@router.post("/mcp", include_in_schema=False)
async def mcp(request: Request, db: Db) -> Response:
    headers = {k.lower(): v for k, v in request.headers.items()}
    if not protocol.origin_allowed(headers.get("origin")):
        return Response(status_code=403)
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > protocol.MAX_BODY:
            return Response(status_code=413)
    answer = await run_in_threadpool(protocol.handle, db, bytes(raw), headers)
    return Response(
        answer.encoded(),
        status_code=answer.status,
        media_type="application/json" if answer.body is not None else None,
        headers={"Cache-Control": "no-store", **answer.headers},
    )


@router.get("/mcp", include_in_schema=False)
@router.delete("/mcp", include_in_schema=False)
def mcp_other() -> Response:
    return Response(status_code=405, headers={"Allow": "POST"})
