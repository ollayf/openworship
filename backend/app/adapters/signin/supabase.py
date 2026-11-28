import uuid

import jwt

from app.adapters.signin.base import Identity, SignInError


class SupabaseSignIn:
    def __init__(self, url: str, jwt_secret: str) -> None:
        self._secret = jwt_secret
        self._jwks = (
            jwt.PyJWKClient(f"{url.rstrip('/')}/auth/v1/.well-known/jwks.json") if url else None
        )

    def verify(self, token: str) -> Identity:
        try:
            header = jwt.get_unverified_header(token)
            if header.get("alg") == "HS256":
                if not self._secret:
                    raise SignInError("HS256 token without a configured secret")
                claims = jwt.decode(
                    token, self._secret, algorithms=["HS256"], audience="authenticated"
                )
            else:
                if self._jwks is None:
                    raise SignInError("No Supabase URL configured")
                key = self._jwks.get_signing_key_from_jwt(token)
                claims = jwt.decode(
                    token, key.key, algorithms=["ES256", "RS256"], audience="authenticated"
                )
            if claims.get("ow_listener"):
                raise SignInError("Listener passes cannot sign in")
            email = claims.get("email") or ""
            if not email:
                raise SignInError("Token has no email")
            meta = claims.get("user_metadata") or {}
            name = meta.get("full_name") or meta.get("name") or ""
            return Identity(uuid.UUID(claims["sub"]), email.lower(), name)
        except (jwt.PyJWTError, KeyError, ValueError) as exc:
            raise SignInError(str(exc)) from exc
