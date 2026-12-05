from fastapi import HTTPException


def not_found(what: str = "Not found") -> HTTPException:
    return HTTPException(404, what)


def forbidden(what: str = "You can't do that here") -> HTTPException:
    return HTTPException(403, what)


def conflict(message: str, current: object | None = None) -> HTTPException:
    return HTTPException(409, {"message": message, "current": current})


def bad_request(message: str) -> HTTPException:
    return HTTPException(400, message)


def unavailable(message: str) -> HTTPException:
    return HTTPException(503, message)
