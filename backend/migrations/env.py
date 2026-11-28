from alembic import context

import app.models
from app.db import Base, make_engine
from app.settings import get_settings

target_metadata = Base.metadata
assert app.models


def run() -> None:
    url = context.config.attributes.get("url") or get_settings().resolved_database_url
    if context.is_offline_mode():
        context.configure(url=url, target_metadata=target_metadata, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return
    engine = make_engine(url)
    with engine.connect() as conn:
        context.configure(connection=conn, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


run()
