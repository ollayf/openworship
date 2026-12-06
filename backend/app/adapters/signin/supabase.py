import time
import uuid
from typing import Any

import httpx
import jwt

from app.adapters.signin.base import Identity, SignInError, SignInUnavailable
from app.adapters.supabase_keys import server_headers

PROVIDERS = ("google", "discord", "github")


class SupabaseSignIn:
    def __init__(
        self, url: str, jwt_secret: str, publishable_key: str = "", secret_key: str = ""
    ) -> None:
        self._url = url.rstrip("/")
        self._publishable_key = publishable_key
        self._secret_key = secret_key
        self._providers: tuple[float, list[str]] | None = None
        self._secret = jwt_secret
        self._jwks = (
            jwt.PyJWKClient(f"{url.rstrip('/')}/auth/v1/.well-known/jwks.json") if url else None
        )

    def _claims(self, token: str) -> dict[str, Any]:
        header = jwt.get_unverified_header(token)
        if header.get("alg") == "HS256":
            if not self._secret:
                raise SignInError("HS256 token without a configured secret")
            return jwt.decode(token, self._secret, algorithms=["HS256"], audience="authenticated")
        if self._jwks is None:
            raise SignInError("No Supabase URL configured")
        key = self._jwks.get_signing_key_from_jwt(token)
        return jwt.decode(token, key.key, algorithms=["ES256", "RS256"], audience="authenticated")

    def verify(self, token: str) -> Identity:
        try:
            claims = self._claims(token)
            if claims.get("is_anonymous"):
                raise SignInError("Anonymous viewers cannot sign in")
            email = claims.get("email") or ""
            if not email:
                raise SignInError("Token has no email")
            meta = claims.get("user_metadata") or {}
            name = meta.get("full_name") or meta.get("name") or ""
            return Identity(uuid.UUID(claims["sub"]), email.lower(), name)
        except (jwt.PyJWTError, KeyError, ValueError) as exc:
            raise SignInError(str(exc)) from exc

    def viewer(self, token: str) -> uuid.UUID:
        try:
            return uuid.UUID(self._claims(token)["sub"])
        except (jwt.PyJWTError, KeyError, ValueError) as exc:
            raise SignInError(str(exc)) from exc

    def providers(self) -> list[str]:
        if self._providers and time.monotonic() - self._providers[0] < 300:
            return self._providers[1]
        try:
            res = httpx.get(
                f"{self._url}/auth/v1/settings",
                headers={"apikey": self._publishable_key},
                timeout=5,
            )
            external = res.json().get("external", {}) if res.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            external = None
        if external is None:
            return list(PROVIDERS)
        found = [p for p in PROVIDERS if external.get(p)]
        self._providers = (time.monotonic(), found)
        return found

    def _person(self, call: Any, person: uuid.UUID) -> bool:
        try:
            res = call(
                f"{self._url}/auth/v1/admin/users/{person}",
                headers=server_headers(self._secret_key),
                timeout=10,
            )
        except httpx.HTTPError as exc:
            raise SignInUnavailable(str(exc)) from exc
        if res.status_code == 404:
            return False
        if not res.is_success:
            raise SignInUnavailable(f"Supabase Auth answered {res.status_code}")
        return True

    def exists(self, person: uuid.UUID) -> bool:
        return self._person(httpx.get, person)

    def remove(self, person: uuid.UUID) -> None:
        self._person(httpx.delete, person)
