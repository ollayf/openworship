from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.json_schema import SkipJsonSchema

LangCode = str
Role = Literal["leader", "people"]
RoleAlign = Literal["left", "split"]
SlideKind = Literal["lyric", "scripture", "image", "video", "blank", "point"]


MAX_SLIDES = 5000


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Slide(Strict):
    id: str = Field(min_length=1, max_length=64)
    kind: SlideKind
    title: str | None = None
    lines: list[str] | None = None
    reference: str | None = None
    section: str | None = None
    sectionStart: bool | None = None
    imageUrl: str | None = None
    imageFit: Literal["contain", "cover"] | None = None
    manual: bool | None = None
    sectionAfter: str | None = None
    sectionBefore: str | None = None
    videoSource: Literal["youtube", "file", "url"] | None = None
    videoUrl: str | None = None
    youtubeId: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{11}$")
    autoplay: bool | None = None
    linesByLang: dict[LangCode, str] | None = None
    lineLangs: list[LangCode] | None = None
    roles: list[Role | None] | None = None
    hiddenRoles: list[Role | None] | None = None
    roleMarks: bool | None = None
    roleAlign: RoleAlign | None = None
    importIndex: int | None = None
    linesByVersion: dict[str, str] | None = None
    referencesByVersion: dict[str, str] | None = None
    verses: str | None = None
    refPerSlide: bool | None = None
    pointType: Literal["quote", "bullets", "statement"] | None = None
    attribution: str | None = None
    listStyle: Literal["bullets", "numbers"] | None = None


class Template(Strict):
    fontScale: float | None = None
    fontFamily: str | None = None
    bg: Literal["black", "white"] | None = None
    align: Literal["center", "left"] | None = None
    referencePosition: Literal["above", "below"] | None = None
    position: Literal["top", "centre"] | None = None
    textCase: Literal["upper", "mixed"] | None = None


class HiddenLangRow(Strict):
    kind: Literal["section", "break", "line"]
    text: str | None = None
    byLang: dict[LangCode, str] | None = None


class HiddenLangs(Strict):
    kept: LangCode
    langs: list[LangCode]
    langsShown: list[LangCode] | None = None
    langLinesPer: int | None = None
    rows: list[HiddenLangRow]


class Chords(Strict):
    key: str
    display: Literal["letters", "numbers"]
    hidden: SkipJsonSchema[bool | None] = Field(default=None, exclude=True)


class ContentBase(Strict):
    format: Literal[1] = 1
    slides: list[Slide] = Field(default_factory=list, max_length=MAX_SLIDES)
    template: Template | None = None


class ScriptureFields(Strict):
    versionRefs: bool | None = None
    refPerSlide: bool | None = None
    versesPerSlide: int | None = Field(default=None, ge=1, le=10)
    keepLineBreaks: bool | None = None
    versions: list[str] | None = None
    scriptureImports: list[str] | None = None
