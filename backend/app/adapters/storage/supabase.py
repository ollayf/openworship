import httpx

from app.adapters.supabase_keys import server_headers

DELETE_BATCH = 100


class SupabaseStorage:
    def __init__(self, url: str, service_key: str, bucket: str) -> None:
        self._url = url.rstrip("/")
        self._key = service_key
        self._bucket = bucket

    def _headers(self) -> dict[str, str]:
        return server_headers(self._key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        res = httpx.post(
            f"{self._url}/storage/v1/object/{self._bucket}/{key}",
            content=data,
            headers={**self._headers(), "Content-Type": content_type, "x-upsert": "true"},
            timeout=60,
        )
        res.raise_for_status()

    def copy(self, source: str, target: str) -> None:
        res = httpx.post(
            f"{self._url}/storage/v1/object/copy",
            json={"bucketId": self._bucket, "sourceKey": source, "destinationKey": target},
            headers=self._headers(),
            timeout=30,
        )
        res.raise_for_status()

    def delete(self, key: str) -> None:
        httpx.delete(
            f"{self._url}/storage/v1/object/{self._bucket}/{key}",
            headers=self._headers(),
            timeout=15,
        )

    def delete_many(self, keys: list[str]) -> list[str]:
        failed = []
        for at in range(0, len(keys), DELETE_BATCH):
            batch = keys[at : at + DELETE_BATCH]
            try:
                res = httpx.request(
                    "DELETE",
                    f"{self._url}/storage/v1/object/{self._bucket}",
                    json={"prefixes": batch},
                    headers=self._headers(),
                    timeout=15,
                )
            except httpx.HTTPError:
                failed.extend(batch)
                continue
            if not res.is_success:
                failed.extend(batch)
        return failed

    def read(self, key: str) -> tuple[bytes, str] | None:
        return None

    def direct_url(self, key: str, seconds: int) -> str | None:
        try:
            res = httpx.post(
                f"{self._url}/storage/v1/object/sign/{self._bucket}/{key}",
                json={"expiresIn": max(60, seconds)},
                headers=self._headers(),
                timeout=10,
            )
        except httpx.HTTPError:
            return None
        if res.status_code != 200:
            return None
        signed = res.json().get("signedURL") or res.json().get("signedUrl")
        if not signed:
            return None
        return signed if signed.startswith("http") else f"{self._url}/storage/v1{signed}"
