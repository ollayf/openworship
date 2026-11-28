from fastapi import APIRouter, Request, Response

from app.access import CurrentUser
from app.features.scripture import service

router = APIRouter(prefix="/scripture", tags=["scripture"])


def _response(found: tuple[int, bytes, str]) -> Response:
    status, body, kind = found
    headers = {"Cache-Control": "private, max-age=86400"} if status == 200 else {}
    return Response(body, status_code=status, media_type=kind, headers=headers)


@router.get("/youversion/{path:path}")
def youversion(path: str, request: Request, user: CurrentUser) -> Response:
    return _response(service.youversion(path, dict(request.query_params)))


@router.get("/bolls/{path:path}")
def bolls(path: str, user: CurrentUser) -> Response:
    return _response(service.bolls(path))
