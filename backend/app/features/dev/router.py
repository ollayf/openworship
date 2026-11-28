from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.adapters import get_signin
from app.adapters.signin.local import TEST_PEOPLE, LocalSignIn

router = APIRouter(prefix="/dev", tags=["dev"])


class Person(BaseModel):
    email: str
    name: str


class SignInRequest(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    name: str = Field(default="", max_length=80)


class SignInReply(BaseModel):
    token: str


@router.get("/people", response_model=list[Person])
def people() -> list[Person]:
    return [Person(**p) for p in TEST_PEOPLE]


@router.post("/signin", response_model=SignInReply)
def signin(body: SignInRequest) -> SignInReply:
    signin = get_signin()
    assert isinstance(signin, LocalSignIn)
    return SignInReply(token=signin.issue(body.email, body.name or body.email.split("@")[0]))
