import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta

from sqlalchemy import Row, case, func, or_, select
from sqlalchemy.orm import Session

from app.access import Access, membership
from app.errors import bad_request, conflict, not_found
from app.features.items import content as content_defs
from app.features.items.models import Item
from app.features.items.schemas import ItemOut
from app.features.media import links
from app.features.media import service as media
from app.features.workspaces.models import User
from app.models_common import utcnow
from app.settings import get_settings


def out(item: Item) -> ItemOut:
    shown = ItemOut.model_validate(item, from_attributes=True)
    shown.added_by = item.adder.shown_name if item.adder else None
    shown.content = links.signed(shown.content, item.workspace_id)
    return shown


def _checked(kind: str, content: dict) -> dict:
    try:
        return content_defs.check(kind, content)
    except content_defs.ContentError as exc:
        raise bad_request(str(exc)) from exc


def _index(item: Item) -> None:
    text = content_defs.plain_text(item.title, item.content)
    item.search_plain = text.lower()
    item.search_text = func.to_tsvector("simple", text)


def list_items(
    db: Session, access: Access, q: str | None = None, since: datetime | None = None
) -> list[ItemOut]:
    stmt = select(Item).where(Item.workspace_id == access.workspace.id)
    if since is None:
        stmt = stmt.where(Item.deleted_at.is_(None))
    else:
        stmt = stmt.where(Item.updated_at >= since)
    if q and q.strip():
        terms = q.strip()
        stmt = stmt.where(
            or_(
                Item.search_text.op("@@")(func.plainto_tsquery("simple", terms)),
                Item.search_plain.contains(terms.lower()),
            )
        )
    stmt = stmt.order_by(Item.created_at.desc())
    return [out(i) for i in db.scalars(stmt)]


def summaries(db: Session, access: Access, q: str | None, limit: int) -> tuple[Sequence[Row], int]:
    where = [Item.workspace_id == access.workspace.id, Item.deleted_at.is_(None)]
    if q and q.strip():
        terms = q.strip()
        where.append(
            or_(
                Item.search_text.op("@@")(func.plainto_tsquery("simple", terms)),
                Item.search_plain.contains(terms.lower()),
            )
        )
    slides = case(
        (
            func.jsonb_typeof(Item.content["slides"]) == "array",
            func.jsonb_array_length(Item.content["slides"]),
        ),
        else_=0,
    )
    rows = db.execute(
        select(Item.id, Item.kind, Item.title, Item.version, slides.label("slides"))
        .where(*where)
        .order_by(Item.created_at.desc())
        .limit(limit)
    ).all()
    total = db.scalar(select(func.count()).select_from(Item).where(*where)) or 0
    return rows, total


def create(
    db: Session,
    access: Access,
    kind: str,
    title: str,
    content: dict,
    item_id: uuid.UUID | None = None,
) -> ItemOut:
    if item_id is not None and db.get(Item, item_id) is not None:
        raise conflict("An item with this id already exists")
    now = utcnow()
    item = Item(
        id=item_id or uuid.uuid4(),
        workspace_id=access.workspace.id,
        kind=kind,
        title=title,
        content=media.adopt(db, access, _checked(kind, content)),
        format=content_defs.CURRENT_FORMAT,
        version=1,
        created_by=access.user.id,
        updated_by=access.user.id,
        created_at=now,
        updated_at=now,
    )
    _index(item)
    db.add(item)
    db.commit()
    db.refresh(item)
    return out(item)


def load(db: Session, user: User, item_id: uuid.UUID, deleted: bool = False) -> tuple[Item, Access]:
    item = db.get(Item, item_id)
    if item is None or (item.deleted_at is not None and not deleted):
        raise not_found("Item not found")
    return item, membership(db, user, item.workspace_id)


SWITCHABLE_KINDS = frozenset({"scripture", "message"})


def save(
    db: Session,
    user: User,
    item_id: uuid.UUID,
    title: str,
    content: dict,
    version: int,
    kind: str | None = None,
) -> ItemOut:
    item, access = load(db, user, item_id)
    db.refresh(item, with_for_update=True)
    if item.deleted_at is not None:
        raise not_found("Item not found")
    if version != item.version:
        raise conflict(
            "Someone else saved this item since you opened it. Your copy has been refreshed.",
            out(item).model_dump(mode="json"),
        )
    kind = kind or item.kind
    if kind != item.kind and {kind, item.kind} != SWITCHABLE_KINDS:
        raise bad_request(f"A {item.kind} can't become a {kind}")
    item.title = title
    item.content = media.adopt(db, access, _checked(kind, content))
    item.kind = kind
    item.format = content_defs.CURRENT_FORMAT
    item.version += 1
    item.updated_by = access.user.id
    item.updated_at = utcnow()
    _index(item)
    db.commit()
    db.refresh(item)
    from app.features.live import service as live

    live.content_changed_for_items(db, [item.id])
    return out(item)


def delete(db: Session, user: User, item_id: uuid.UUID) -> None:
    item, _ = load(db, user, item_id)
    item.deleted_at = utcnow()
    item.updated_at = utcnow()
    db.commit()
    from app.features.live import service as live

    live.content_changed_for_items(db, [item.id])


def restore(db: Session, user: User, item_id: uuid.UUID) -> ItemOut:
    item, _ = load(db, user, item_id, deleted=True)
    if item.deleted_at is None:
        return out(item)
    if item.deleted_at < utcnow() - timedelta(days=get_settings().trash_days):
        raise not_found("Item not found")
    item.deleted_at = None
    item.updated_at = utcnow()
    item.version += 1
    db.commit()
    db.refresh(item)
    return out(item)


def copy_to(
    db: Session, user: User, item_id: uuid.UUID, workspace_id: uuid.UUID, new_id: uuid.UUID | None
) -> ItemOut:
    item, _ = load(db, user, item_id)
    target = membership(db, user, workspace_id)
    return create(db, target, item.kind, item.title, dict(item.content), new_id)


def deleted_items(db: Session, access: Access) -> list[ItemOut]:
    since = utcnow() - timedelta(days=get_settings().trash_days)
    stmt = (
        select(Item)
        .where(
            Item.workspace_id == access.workspace.id,
            Item.deleted_at.is_not(None),
            Item.deleted_at >= since,
        )
        .order_by(Item.deleted_at.desc())
    )
    return [out(i) for i in db.scalars(stmt)]


def by_ids(db: Session, workspace_id: uuid.UUID, ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, Item]:
    if not ids:
        return {}
    rows = db.scalars(
        select(Item).where(
            Item.id.in_(list(ids)), Item.workspace_id == workspace_id, Item.deleted_at.is_(None)
        )
    )
    return {i.id: i for i in rows}
