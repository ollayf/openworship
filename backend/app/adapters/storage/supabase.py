import httpx


class SupabaseStorage:
    def __init__(self, url: str, service_key: str, bucket: str) -> None:
        self._url = url.rstrip("/")
        self._key = service_key
        self._bucket = bucket

    def _headers(self) -> dict[str, str]:
        return {"apikey": self._key, "Authorization": f"Bearer {self._key}"}

    def put(self, key: str, data: bytes, content_type: str) -> None:
        res = httpx.post(
            f"{self._url}/storage/v1/object/{self._bucket}/{key}",
            content=data,
            headers={**self._headers(), "Content-Type": content_type, "x-upsert": "true"},
            timeout=60,
        )
        res.raise_for_status()

    def delete(self, key: str) -> None:
        httpx.delete(
            f"{self._url}/storage/v1/object/{self._bucket}/{key}",
            headers=self._headers(),
            timeout=15,
        )

    def public_url(self, key: str) -> str:
        return f"{self._url}/storage/v1/object/public/{self._bucket}/{key}"

    def key_from_url(self, url: str) -> str | None:
        prefix = f"{self._url}/storage/v1/object/public/{self._bucket}/"
        return url[len(prefix) :] if url.startswith(prefix) else None
