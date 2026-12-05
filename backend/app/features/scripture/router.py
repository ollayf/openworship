from fastapi import APIRouter, Request, Response
from pydantic import BaseModel

from app.access import CurrentUser
from app.features.scripture import service

router = APIRouter(prefix="/scripture", tags=["scripture"])


def _response(found: tuple[int, bytes, str]) -> Response:
    status, body, kind = found
    headers = {"Cache-Control": "private, max-age=86400"} if status == 200 else {}
    return Response(body, status_code=status, media_type=kind, headers=headers)


class ReadableOut(BaseModel):
    youversion: list[int] | None


@router.get("/versions", response_model=ReadableOut)
def readable(response: Response) -> ReadableOut:
    ids = service.readable_youversion()
    response.headers["Cache-Control"] = (
        "public, max-age=3600, s-maxage=86400" if ids else "no-store"
    )
    return ReadableOut(youversion=sorted(ids) if ids else None)


@router.get("/youversion/{path:path}")
def youversion(path: str, request: Request, user: CurrentUser) -> Response:
    params = dict(request.query_params)
    return _response(service.patiently(lambda: service.youversion(path, params)))


@router.get("/bolls/{path:path}")
def bolls(path: str, user: CurrentUser) -> Response:
    return _response(service.patiently(lambda: service.bolls(path)))
