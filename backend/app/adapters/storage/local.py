from pathlib import Path

PREFIX = "/api/media/files/"


class LocalStorage:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)

    def path(self, key: str) -> Path:
        target = (self.root / key).resolve()
        if self.root.resolve() not in target.parents:
            raise ValueError("Key escapes the media folder")
        return target

    def put(self, key: str, data: bytes, content_type: str) -> None:
        target = self.path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        target.with_name(target.name + ".type").write_text(content_type)

    def read(self, key: str) -> tuple[bytes, str] | None:
        target = self.path(key)
        if not target.is_file():
            return None
        meta = target.with_name(target.name + ".type")
        kind = meta.read_text() if meta.is_file() else "application/octet-stream"
        return target.read_bytes(), kind

    def delete(self, key: str) -> None:
        target = self.path(key)
        target.unlink(missing_ok=True)
        target.with_name(target.name + ".type").unlink(missing_ok=True)

    def public_url(self, key: str) -> str:
        return PREFIX + key

    def key_from_url(self, url: str) -> str | None:
        idx = url.find(PREFIX)
        return url[idx + len(PREFIX) :] if idx >= 0 else None
