from fastapi import APIRouter, FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware

from app.adapters import get_live_channel
from app.features.agents.router import discovery as agents_discovery
from app.features.agents.router import router as agents_router
from app.features.config.router import router as config_router
from app.features.feedback.router import router as feedback_router
from app.features.invitations.router import router as invitations_router
from app.features.items.router import router as items_router
from app.features.live.router import router as live_router
from app.features.maintenance.router import router as maintenance_router
from app.features.media.router import files_router
from app.features.media.router import router as media_router
from app.features.public.router import router as public_router
from app.features.scripture.router import router as scripture_router
from app.features.sets.router import router as sets_router
from app.features.workspaces.router import router as workspaces_router
from app.finite_json import FiniteJson
from app.settings import get_settings

SENTRY_DATA = {"stack_frame_variables": False, "http_bodies": []}


def create_app() -> FastAPI:
    settings = get_settings()
    if settings.sentry_dsn:
        import sentry_sdk

        sentry_sdk.init(dsn=settings.sentry_dsn, traces_sample_rate=0, data_collection=SENTRY_DATA)

    app = FastAPI(
        title="OpenWorship", version="0.1.0", openapi_url="/api/openapi.json", docs_url="/api/docs"
    )
    app.add_middleware(FiniteJson)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.public_origin],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    api = APIRouter(prefix="/api")

    @api.get("/health", tags=["config"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    for r in (
        config_router,
        workspaces_router,
        items_router,
        sets_router,
        live_router,
        public_router,
        scripture_router,
        media_router,
        invitations_router,
        feedback_router,
        maintenance_router,
        agents_router,
    ):
        api.include_router(r)

    if settings.adapter("signin") == "local":
        from app.features.dev.router import router as dev_router

        api.include_router(dev_router)

    api.include_router(files_router)

    if settings.adapter("live_channel") == "local":
        from app.adapters.live_channel.local import LocalLiveChannel

        channel = get_live_channel()
        assert isinstance(channel, LocalLiveChannel)

        @api.websocket("/live-channel")
        async def live_channel(ws: WebSocket, topic: str) -> None:
            await channel.listen(topic, ws)

    app.include_router(api)
    app.include_router(agents_discovery)
    return app


app = create_app()
