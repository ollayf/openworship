import secrets


def long_code() -> str:
    return secrets.token_urlsafe(18)
