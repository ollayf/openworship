import difflib
import re
from dataclasses import dataclass

from app.features.scripture.catalog import YV_BIBLES
from app.features.scripture.catalog_titles import YV_TITLES

BOLLS_ON_YOUVERSION: dict[str, int] = {
    "NIV": 111,
    "NASB": 100,
    "AMP": 1588,
    "LBLA": 89,
    "NVI": 128,
    "NVIPT": 129,
    "BDS": 21,
    "FRLSG": 93,
    "NAV": 101,
}

BOLLS_ONLY: tuple[tuple[str, str | None, str, str], ...] = (
    ("NLT", None, "New Living Translation", "en"),
    ("ESV", None, "English Standard Version", "en"),
    ("NRSVCE", None, "New Revised Standard", "en"),
    ("NKJV", None, "New King James Version", "en"),
    ("KJV", None, "King James Version", "en"),
    ("MSG", None, "The Message", "en"),
    ("JPNICT", None, "新共同訳 (New Interconfessional)", "ja"),
    ("NJB", None, "新改訳 (New Japanese Bible)", "ja"),
    ("JPKJV", None, "Japanese King James", "ja"),
    ("CUNPS", None, "和合本 Union (simplified)", "zh"),
    ("PCBS", None, "思高 Pastoral (simplified)", "zh"),
    ("CUV", None, "和合本 Union (traditional)", "zh-Hant-TW"),
    ("CUNP", None, "和合本 Union New Punctuation", "zh-Hant-TW"),
    ("PCB", None, "思高 Pastoral (traditional)", "zh-Hant-TW"),
    ("ChiSB", None, "Studium Biblicum", "zh-Hant-TW"),
    ("KRV", None, "개역한글 Korean Revised", "ko"),
    ("RNKSV", None, "새번역 New Korean Standard", "ko"),
    ("TB", None, "Terjemahan Baru", "id"),
    ("SVD", None, "Smith and Van Dyke", "ar"),
    ("RV1960", None, "Reina-Valera 1960", "es"),
    ("NTV", None, "Nueva Traducción Viviente", "es"),
    ("PDT", None, "Palabra de Dios para Todos", "es"),
    ("ARA", None, "Almeida Revista e Atualizada", "pt"),
    ("NAA", None, "Nova Almeida Atualizada", "pt"),
    ("NTLH", None, "Nova Tradução na Linguagem de Hoje", "pt"),
    ("NVT", None, "Nova Versão Transformadora", "pt"),
    ("NBS", None, "Nouvelle Bible Segond", "fr"),
    ("FRPDV17", None, "Parole de Vie", "fr"),
    ("S00", "SCH2000", "Schlachter 2000", "de"),
)

YV_KEY = re.compile(r"^yv:(\d+)$")


@dataclass(frozen=True)
class Version:
    key: str
    abbr: str
    tag: str
    title: str = ""
    yv_id: int | None = None


def yv_key(bible_id: int) -> str:
    return f"yv:{bible_id}"


def _build() -> tuple[dict[str, Version], dict[str, str]]:
    by_key: dict[str, Version] = {}
    for bible_id, tag, abbr in YV_BIBLES:
        by_key[yv_key(bible_id)] = Version(yv_key(bible_id), abbr, tag, yv_id=bible_id)
    for code, abbr, title, tag in BOLLS_ONLY:
        by_key[code] = Version(code, abbr or code, tag, title)
    by_abbr: dict[str, str] = {}
    for code, bible_id in BOLLS_ON_YOUVERSION.items():
        by_abbr[code] = yv_key(bible_id)
    for code, abbr, _title, _tag in BOLLS_ONLY:
        by_abbr[code] = code
        if abbr:
            by_abbr[abbr] = code
    for bible_id, _tag, abbr in YV_BIBLES:
        by_abbr.setdefault(abbr, yv_key(bible_id))
    return by_key, by_abbr


BY_KEY, KEY_BY_ABBR = _build()


def canonical(key: str) -> str:
    bible_id = BOLLS_ON_YOUVERSION.get(key)
    return yv_key(bible_id) if bible_id else key


def info(key: str) -> Version | None:
    return BY_KEY.get(canonical(key))


def abbr(key: str) -> str:
    found = info(key)
    return found.abbr if found else key


def yv_id(key: str) -> int | None:
    found = YV_KEY.match(canonical(key))
    return int(found.group(1)) if found else None


def resolve(wanted: str) -> Version | None:
    text = wanted.strip()
    if not text:
        return None
    if text in BY_KEY or text in BOLLS_ON_YOUVERSION:
        return info(text)
    key = KEY_BY_ABBR.get(text)
    if key is None:
        upper = {a.upper(): k for a, k in KEY_BY_ABBR.items()}
        key = upper.get(text.upper())
    return info(key) if key else None


def refused_message(path_or_key: str) -> str:
    found = re.match(r"^(?:bibles/|yv:)(\d+)", path_or_key)
    name = abbr(yv_key(int(found.group(1)))) if found else "This version"
    return f"{name} isn't available with this server's YouVersion key. Pick another version."


def without_youversion() -> list[str]:
    return [abbr or code for code, abbr, _title, _tag in BOLLS_ONLY]


def examples(readable: frozenset[int] | None, limit: int = 8) -> list[str]:
    yv: list[str] = []
    for i in dict.fromkeys((*BOLLS_ON_YOUVERSION.values(), *sorted(readable or ()))):
        found = BY_KEY.get(yv_key(i))
        if i not in (readable or ()) or found is None or found.tag != "en":
            continue
        named = resolve(found.abbr)
        if named is not None and named.key == found.key:
            yv.append(found.abbr)
    keyless = [abbr or code for code, abbr, _t, tag in BOLLS_ONLY if tag == "en"]
    return list(dict.fromkeys(yv[:3] + keyless))[:limit]


def english_suggestions(limit: int = 12) -> list[str]:
    bolls = [code for code, _a, _t, tag in BOLLS_ONLY if tag == "en"]
    yv = [abbr(yv_key(i)) for i in BOLLS_ON_YOUVERSION.values() if info(yv_key(i))]
    return (yv[:3] + bolls)[:limit]


def _works(version: Version, readable: frozenset[int] | None) -> bool:
    return version.yv_id is None or version.yv_id in (readable or ())


EVERYDAY = ("ESV", "NKJV", "NLT", "KJV", "BSB")


def nearby(key: str, readable: frozenset[int] | None, limit: int = 5) -> list[str]:
    wanted = info(key)
    tag = wanted.tag if wanted else "en"
    base = tag.split("-")[0]
    found: list[Version] = []
    for test in (lambda v: v.tag == tag, lambda v: v.tag.split("-")[0] == base):
        found += [v for v in BY_KEY.values() if test(v) and v not in found]
    first = [resolve(a) for a in EVERYDAY] if base == "en" else []
    usable = [
        v.abbr
        for v in [*first, *found]
        if v is not None
        and v.key != canonical(key)
        and _works(v, readable)
        and resolve(v.abbr) == v
    ]
    return list(dict.fromkeys(usable + examples(readable)))[:limit]


def title_of(version: Version) -> str:
    return version.title or YV_TITLES.get(version.yv_id or 0, "")


def send_as(version: Version) -> str:
    return version.abbr if resolve(version.abbr) == version else version.key


def language(version: Version) -> str:
    return version.tag.split("-")[0]


def working(readable: frozenset[int] | None) -> list[Version]:
    keyless = [BY_KEY[code] for code, _a, _t, _tag in BOLLS_ONLY]
    yv = [BY_KEY[yv_key(i)] for i in sorted(readable or ()) if yv_key(i) in BY_KEY]
    return keyless + yv


def described(version: Version) -> str:
    name = title_of(version)
    where = f" (YouVersion {version.key})" if version.yv_id else ""
    return f"{send_as(version)}: {name}{where}" if name else f"{send_as(version)}{where}"


def nearest(wanted: str, readable: frozenset[int] | None, limit: int = 5) -> list[str]:
    text = wanted.strip()
    pool = working(readable)
    by_upper = {send_as(v).upper(): send_as(v) for v in pool}
    close = difflib.get_close_matches(text.upper(), list(by_upper), n=limit, cutoff=0.5)
    named = (
        [send_as(v) for v in pool if text.lower() in title_of(v).lower()] if len(text) >= 3 else []
    )
    return list(dict.fromkeys(named + [by_upper[c] for c in close]))[:limit]
