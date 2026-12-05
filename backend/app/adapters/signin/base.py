import uuid
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Identity:
    id: uuid.UUID
    email: str
    name: str


class SignInError(Exception):
    pass


class SignInUnavailable(Exception):
    pass


class SignIn(Protocol):
    def verify(self, token: str) -> Identity: ...

    def viewer(self, token: str) -> uuid.UUID: ...

    def providers(self) -> list[str]: ...

    def exists(self, person: uuid.UUID) -> bool: ...

    def remove(self, person: uuid.UUID) -> None: ...
