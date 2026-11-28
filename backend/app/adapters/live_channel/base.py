from typing import Any, Protocol


class LiveChannel(Protocol):
    def publish(self, topic: str, event: str, payload: dict[str, Any]) -> None: ...

    def listener_access(self, topic: str) -> dict[str, Any]: ...
