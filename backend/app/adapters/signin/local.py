import time
import uuid

import jwt

from app.adapters.signin.base import Identity, SignInError

TEST_PEOPLE = [
    {"email": "ada@example.test", "name": "Ada Operator"},
    {"email": "ben@example.test", "name": "Ben Member"},
    {"email": "cy@example.test", "name": "Cy Admin"},
]


def person_id(email: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"openworship-local:{email.lower()}")


class LocalSignIn:
    def __init__(self, secret: str) -> None:
        self._secret = secret

    def issue(self, email: str, name: str) -> str:
        now = int(time.time())
        claims = {
            "sub": str(person_id(email)),
            "email": email.lower(),
            "name": name,
            "iat": now,
            "exp": now + 7 * 24 * 3600,
            "iss": "openworship-local",
        }
        return jwt.encode(claims, self._secret, algorithm="HS256")

    def verify(self, token: str) -> Identity:
        try:
            claims = jwt.decode(
                token, self._secret, algorithms=["HS256"], issuer="openworship-local"
            )
            return Identity(uuid.UUID(claims["sub"]), claims["email"], claims.get("name", ""))
        except (jwt.PyJWTError, KeyError, ValueError) as exc:
            raise SignInError(str(exc)) from exc

    def viewer(self, token: str) -> uuid.UUID:
        return self.verify(token).id

    def providers(self) -> list[str]:
        return []
