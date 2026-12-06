import json
import math
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field

from app.features.scripture import versions
from app.features.scripture.text import CJK_SPACE, REF_GAP, WS, S, js_len, split_ws, trim

BOOKS: tuple[tuple[int, tuple[str, ...]], ...] = (
    (1, ("genesis", "gen", "ge", "gn")),
    (2, ("exodus", "exo", "ex")),
    (3, ("leviticus", "lev", "lv")),
    (4, ("numbers", "num", "nm", "nb")),
    (5, ("deuteronomy", "deut", "dt")),
    (6, ("joshua", "josh", "jos")),
    (7, ("judges", "judg", "jdg")),
    (8, ("ruth", "ru")),
    (9, ("1 samuel", "1samuel", "1 sam", "1sam", "1sa")),
    (10, ("2 samuel", "2samuel", "2 sam", "2sam", "2sa")),
    (11, ("1 kings", "1kings", "1 kgs", "1kgs", "1ki")),
    (12, ("2 kings", "2kings", "2 kgs", "2kgs", "2ki")),
    (13, ("1 chronicles", "1chronicles", "1 chr", "1chr", "1ch")),
    (14, ("2 chronicles", "2chronicles", "2 chr", "2chr", "2ch")),
    (15, ("ezra", "ezr")),
    (16, ("nehemiah", "neh")),
    (17, ("esther", "est")),
    (18, ("job", "jb")),
    (19, ("psalms", "psalm", "ps")),
    (20, ("proverbs", "prov", "pr")),
    (21, ("ecclesiastes", "eccl", "ec", "qoh")),
    (22, ("song of solomon", "song of songs", "song", "sos", "sng")),
    (23, ("isaiah", "isa", "is")),
    (24, ("jeremiah", "jer")),
    (25, ("lamentations", "lam")),
    (26, ("ezekiel", "ezek", "ezk")),
    (27, ("daniel", "dan", "dn")),
    (28, ("hosea", "hos")),
    (29, ("joel", "jl")),
    (30, ("amos", "am")),
    (31, ("obadiah", "obad", "ob")),
    (32, ("jonah", "jon")),
    (33, ("micah", "mic", "mi")),
    (34, ("nahum", "nah")),
    (35, ("habakkuk", "hab")),
    (36, ("zephaniah", "zeph", "zep")),
    (37, ("haggai", "hag")),
    (38, ("zechariah", "zech", "zec")),
    (39, ("malachi", "mal")),
    (40, ("matthew", "matt", "mt")),
    (41, ("mark", "mk", "mrk")),
    (42, ("luke", "lk")),
    (43, ("john", "jn", "jhn")),
    (44, ("acts", "ac")),
    (45, ("romans", "rom", "ro")),
    (46, ("1 corinthians", "1corinthians", "1 cor", "1cor", "1co")),
    (47, ("2 corinthians", "2corinthians", "2 cor", "2cor", "2co")),
    (48, ("galatians", "gal")),
    (49, ("ephesians", "eph")),
    (50, ("philippians", "phil", "php")),
    (51, ("colossians", "col")),
    (52, ("1 thessalonians", "1thessalonians", "1 thess", "1thess", "1th")),
    (53, ("2 thessalonians", "2thessalonians", "2 thess", "2thess", "2th")),
    (54, ("1 timothy", "1timothy", "1 tim", "1tim", "1ti")),
    (55, ("2 timothy", "2timothy", "2 tim", "2tim", "2ti")),
    (56, ("titus", "ti")),
    (57, ("philemon", "phlm", "phm")),
    (58, ("hebrews", "heb")),
    (59, ("james", "jas", "jm")),
    (60, ("1 peter", "1peter", "1 pet", "1pet", "1pe")),
    (61, ("2 peter", "2peter", "2 pet", "2pet", "2pe")),
    (62, ("1 john", "1john", "1 jn", "1jn")),
    (63, ("2 john", "2john", "2 jn", "2jn")),
    (64, ("3 john", "3john", "3 jn", "3jn")),
    (65, ("jude", "jud")),
    (66, ("revelation", "rev", "re")),
)

USFM_BOOKS = (
    "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA "
    "JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO "
    "2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV"
).split()

BOOK_LOOKUP = {name: book_id for book_id, names in BOOKS for name in names}

BOOK_RE = re.compile(
    rf"^([0-9]?{S}*[A-Za-z][A-Za-z{WS}]*?){S}+([0-9]+)(?::([0-9]+))?"
    rf"(?:{S}*[-–]{S}*(?:([0-9]?{S}*[A-Za-z][A-Za-z{WS}]*?){S}+([0-9]+):([0-9]+)"
    r"|([0-9]+):([0-9]+)|([0-9]+)))?\Z"
)


class PassageError(ValueError):
    pass


@dataclass
class Ref:
    book_id: int
    book_name: str
    start_chapter: int
    start_verse: int
    end_chapter: int
    end_verse: int
    whole_chapter: bool


@dataclass
class Verse:
    chapter: int
    verse: int
    text: str


@dataclass
class Passage:
    reference: str
    book_name: str
    verses: list[Verse] = field(default_factory=list)


def book_display_name(book_id: int) -> str:
    for bid, names in BOOKS:
        if bid == book_id:
            return re.sub(r"\b(?!of\b)\w", lambda m: m.group(0).upper(), names[0], flags=re.ASCII)
    return ""


BOLLS_TITLED_BOOKS = frozenset({"NKJV"})


def plain_book_name(book_id: int) -> str:
    return "Psalm" if book_id == 19 else book_display_name(book_id)


def lookup_book(raw: str) -> int | None:
    key = trim(re.sub(f"{S}+", " ", raw.lower()))
    return BOOK_LOOKUP.get(key) or BOOK_LOOKUP.get(re.sub(S, "", key))


ONE_CHAPTER_BOOKS = frozenset({31, 57, 63, 64, 65})
LIST_MARK = "[,;\uff0c\uff1b]"
BARE = re.compile(
    rf"^[0-9]+(?:{S}*[:\uff1a]{S}*[0-9]+)?(?:{S}*[-\u2013\u2014~]{S}*[0-9]+(?:[:\uff1a][0-9]+)?)?\Z"
)
REF_HEAD = re.compile(
    rf"^(.*?[^0-9{WS}:\uff1a.,\-\u2013\u2014~]){S}*([0-9]+)(?:{S}*[:\uff1a]{S}*([0-9]+))?"
)
RANGE_END_CHAPTER = re.compile(rf"[-\u2013\u2014~]{S}*([0-9]+)[:\uff1a]{S}*[0-9]+{S}*\Z")


def split_references(text: str) -> list[str]:
    parts = [p for p in (trim(p) for p in re.split(LIST_MARK, text)) if p]
    if len(parts) <= 1:
        return [trim(text)]
    out: list[str] = []
    book: str | None = None
    chapter = ""
    had_verse = False
    for part in parts:
        if BARE.match(part):
            if book is None:
                return [trim(text)]
            colon = re.search("[:\uff1a]", part)
            part = f"{book} {part}" if colon or not had_verse else f"{book} {chapter}:{part}"
        out.append(part)
        head = REF_HEAD.match(part)
        if head is None:
            book = None
            continue
        book, chapter, had_verse = trim(head.group(1)), head.group(2), head.group(3) is not None
        end = RANGE_END_CHAPTER.search(part)
        if end:
            chapter = end.group(1)
    return out


def parse_reference(text: str) -> Ref | None:
    m = BOOK_RE.match(trim(text))
    if not m:
        return None
    book_id = lookup_book(m.group(1))
    if not book_id:
        return None
    start_chapter = int(m.group(2))
    start_verse = int(m.group(3)) if m.group(3) is not None else None
    end_chapter = start_chapter
    end_verse = start_verse if start_verse is not None else 999
    if m.group(4):
        other = lookup_book(m.group(4))
        if not other or other != book_id:
            return None
        end_chapter = int(m.group(5))
        end_verse = int(m.group(6))
    elif m.group(7):
        end_chapter = int(m.group(7))
        end_verse = int(m.group(8))
    elif m.group(9):
        end_verse = int(m.group(9))
    if book_id in ONE_CHAPTER_BOOKS and start_verse is None and not m.group(4):
        if m.group(9):
            start_verse, end_verse = start_chapter, int(m.group(9))
        elif start_chapter > 1:
            start_verse = end_verse = start_chapter
        if start_verse is not None:
            start_chapter = end_chapter = 1
    return Ref(
        book_id=book_id,
        book_name=book_display_name(book_id),
        start_chapter=start_chapter,
        start_verse=start_verse if start_verse is not None else 1,
        end_chapter=end_chapter,
        end_verse=end_verse,
        whole_chapter=start_verse is None,
    )


def strip_tags(value: str) -> str:
    while True:
        changed = re.sub(r"<[^>]+>", "", value)
        if changed == value:
            return value
        value = changed


SUPERSCRIPTION = re.compile(
    rf"^(book{S}+(?:[ivx]+|[0-9]+)\b|psalms?{S}+[0-9]+\b|for the (director|choir|leader|chief)\b"
    r"|to the chief musician\b|a (psalm|song|prayer|maskil|maschil|miktam|michtam|shiggaion"
    r"|contemplation|petition)\b|an? (psalm|song|prayer)\b|of (david|asaph|solomon|moses|heman"
    r"|ethan|the sons of korah|jeduthun)\b|a song of ascents\b|according to\b)",
    re.IGNORECASE | re.ASCII,
)

CJK_BRACKETS = (("〔", "〕"), ("［", "］"), ("【", "】"), ("（", "）"))

BR = re.compile(r"<br\s*/?>", re.IGNORECASE)


def _search(pattern: re.Pattern[str], value: str) -> int:
    m = pattern.search(value)
    return m.start() if m else -1


def clean_verse_text(text: str, remove_line_breaks: bool, superscription: bool = False) -> str:
    out = text
    out = re.sub(r"<sup\b[^>]*>[\s\S]*?</sup>", "", out, flags=re.IGNORECASE | re.ASCII)
    out = re.sub(
        r"<p\b[^>]*align=['\"]center['\"][^>]*>[\s\S]*?</p>",
        "",
        out,
        flags=re.IGNORECASE | re.ASCII,
    )

    if superscription:
        out = re.sub(
            rf"^{S}*(?:LIBRO|LIVRO|LIVRE){S}+[^()<]*\([^)]*\){S}*",
            "",
            out,
            count=1,
            flags=re.IGNORECASE,
        )
        out = re.sub(
            rf"^{S}*(?:Salmos?|Psaume|Psalm){S}+[0-9]+{S}+(?=[^0-9<])",
            "",
            out,
            count=1,
            flags=re.IGNORECASE,
        )
        out = re.sub(
            rf"^{S}*(?:<i>)?第(?:</i>)?{S}*(?:<i>)?[一二三四五1-5](?:</i>)?{S}*(?:<i>)?巻(?:</i>)?{S}*",
            "",
            out,
            count=1,
        )

        def note(m: re.Match[str]) -> str:
            return "" if SUPERSCRIPTION.search(trim(strip_tags(m.group(1)))) else m.group(0)

        out = re.sub(
            rf"^{S}*<i>([\s\S]*?)</i>({S}*</i>)?{S}*", note, out, count=1, flags=re.IGNORECASE
        )
        for open_, close in CJK_BRACKETS:
            if _trim_start(out).startswith(open_):
                end = out.find(close)
                if end > 0:
                    out = re.sub(
                        rf"^{S}*(<br{S}*/?>)?{S}*",
                        "",
                        out[end + len(close) :],
                        count=1,
                        flags=re.IGNORECASE,
                    )
                break
        for _ in range(6):
            br_idx = _search(BR, out)
            if br_idx <= 0:
                break
            head = trim(strip_tags(out[:br_idx]))
            if not SUPERSCRIPTION.search(head):
                break
            out = re.sub(r"^<br\s*/?>", "", out[br_idx:], count=1, flags=re.IGNORECASE)

    for tag in ("S", "h", "f", "pb", "n", "e", "t"):
        out = re.sub(rf"<{tag}\b[^>]*>[\s\S]*?</{tag}>", "", out, flags=re.IGNORECASE | re.ASCII)
    out = re.sub(r"<(?:pb|n|e)\b[^>]*/>", "", out, flags=re.IGNORECASE | re.ASCII)

    br_idx = _search(BR, out)
    if br_idx > 0:
        head = trim(strip_tags(out[:br_idx]))
        words = split_ws(head)
        head_is_title = (
            js_len(head) > 0
            and js_len(head) < 120
            and not re.search(rf"[.!?;:]{S}*[\"'”’)]?\Z", head)
            and (
                re.match(r"\A[A-Z0-9][^a-z\n]*\Z", head) is not None
                or len([w for w in words if re.match(r"[A-Z]", w)]) >= math.ceil(len(words) * 0.6)
            )
        )
        if head_is_title:
            out = re.sub(r"^<br\s*/?>", "", out[br_idx:], count=1, flags=re.IGNORECASE)

    out = BR.sub(" " if remove_line_breaks else "\n", out)
    out = strip_tags(out)
    out = re.sub(rf"^{S}*\*\*[^*\n]+\*\*{S}*", "", out)
    out = CJK_SPACE.sub("", out)
    if remove_line_breaks:
        out = re.sub(f"{S}+", " ", out)
    else:
        lines = (trim(re.sub(r"[ \t]+", " ", line)) for line in out.split("\n"))
        out = "\n".join(line for line in lines if line)
    return trim(out)


def _trim_start(value: str) -> str:
    return re.sub(f"^{S}+", "", value)


HEADING_DIV = re.compile(
    r'<div class="(?:d|s\d?|ms\d?|mr|r|sr|sp|cl|qa|qd|mt\d?|mte\d?|sd\d?)"[^>]*>[\s\S]*?</div>',
    re.ASCII,
)
VERSE_MARK = re.compile(r'<span class="yv-v"([^>]*)></span>')
ENTITIES = {"amp": "&", "lt": "<", "gt": ">", "quot": '"', "apos": "'", "nbsp": " "}


def decode_entities(value: str) -> str:
    def one(m: re.Match[str]) -> str:
        entity = m.group(1)
        if entity[0] == "#":
            try:
                n = int(entity[2:], 16) if entity[1] in "xX" else int(entity[1:])
                return chr(n)
            except (ValueError, OverflowError):
                return m.group(0)
        return ENTITIES.get(entity.lower(), m.group(0))

    return re.sub(r"&(#x[0-9a-f]+|#\d+|[a-z]+);", one, value, flags=re.IGNORECASE | re.ASCII)


@dataclass
class YvVerse:
    verse: int
    text: str
    end_verse: int | None = None


def parse_yv_html(markup: str, keep_line_breaks: bool) -> list[YvVerse]:
    body = HEADING_DIV.sub(
        lambda block: "".join(v.group(0) for v in VERSE_MARK.finditer(block.group(0))), markup
    )
    body = re.sub(r'<span class="yv-vlbl"[^>]*>[\s\S]*?</span>', "", body)
    body = re.sub(r"</div>|<br\s*/?>", "\n", body)
    found: list[YvVerse] = []
    marks = list(VERSE_MARK.finditer(body))
    for i, m in enumerate(marks):

        def attr(name: str, attrs: str = m.group(1)) -> int:
            hit = re.search(rf"\b{name}=\"(\d+)\"", attrs, re.ASCII)
            return int(hit.group(1)) if hit else 0

        verse = attr("v")
        if not verse:
            continue
        end = attr("ev")
        raw = body[m.end() : marks[i + 1].start() if i + 1 < len(marks) else None]
        plain = re.sub(r"[<>]", "", re.sub(r"<[^>]*>", "", raw))
        text = CJK_SPACE.sub("", decode_entities(plain))
        if keep_line_breaks:
            lines = (trim(re.sub(f"{S}+", " ", line)) for line in text.split("\n"))
            text = "\n".join(line for line in lines if line)
        else:
            text = trim(re.sub(f"{S}+", " ", text))
        if not text:
            continue
        found.append(YvVerse(verse, text, end if end > verse else None))
    return found


def book_name_from_reference(reference: str) -> str:
    return trim(re.sub(rf"{REF_GAP}*[\d:：.,\-–—]+{REF_GAP}*\Z", "", reference))


Fetch = Callable[[str, str, dict[str, str], float], tuple[int, bytes]]
BUDGET_SECONDS = 20.0
REQUEST_SECONDS = 15.0
RETRY_PAUSES = (0.5, 1.5)
KEEP_SECONDS = 600.0
KEEP_MOST = 300


class Kept:
    def __init__(self) -> None:
        self.found: OrderedDict[str, tuple[float, object]] = OrderedDict()
        self.lock = threading.Lock()

    def get(self, key: str) -> object | None:
        with self.lock:
            entry = self.found.get(key)
            if entry is None:
                return None
            if time.monotonic() - entry[0] > KEEP_SECONDS:
                del self.found[key]
                return None
            self.found.move_to_end(key)
            return entry[1]

    def put(self, key: str, value: object) -> None:
        with self.lock:
            self.found[key] = (time.monotonic(), value)
            self.found.move_to_end(key)
            while len(self.found) > KEEP_MOST:
                self.found.popitem(last=False)

    def clear(self) -> None:
        with self.lock:
            self.found.clear()


KEPT = Kept()


@dataclass
class Fetcher:
    get: Fetch
    budget: float = BUDGET_SECONDS
    chapters: dict[str, object] = field(default_factory=dict)
    started: float = field(default_factory=time.monotonic)
    kept: Kept = field(default_factory=lambda: KEPT)

    def remaining(self) -> float:
        return self.budget - (time.monotonic() - self.started)

    def json(self, source: str, path: str, params: dict[str, str] | None = None) -> object:
        cache_key = f"{source}:{path}:{sorted((params or {}).items())}"
        if cache_key not in self.chapters:
            earlier = self.kept.get(cache_key)
            if earlier is not None:
                self.chapters[cache_key] = earlier
                return earlier
            status, body = self._fetch(source, path, params or {})
            if status == 404:
                raise PassageError("That passage isn't in this version.")
            if status == 403 and source == "youversion":
                raise PassageError(versions.refused_message(path))
            if status == 429:
                raise PassageError("The Bible service is busy. Try again in a few seconds.")
            if status != 200:
                raise PassageError(f"Lookup failed ({status}). Try again in a moment.")
            try:
                self.chapters[cache_key] = json.loads(body)
            except ValueError as exc:
                raise PassageError("Lookup failed. Try again in a moment.") from exc
            self.kept.put(cache_key, self.chapters[cache_key])
        return self.chapters[cache_key]

    def _fetch(self, source: str, path: str, params: dict[str, str]) -> tuple[int, bytes]:
        for pause in (*RETRY_PAUSES, None):
            left = self.remaining()
            if left <= 1:
                raise PassageError(
                    "Fetching the verses took too long. Ask for fewer or shorter passages."
                )
            status, body = self.get(source, path, params, min(left, REQUEST_SECONDS))
            if status != 429 or pause is None or self.remaining() <= pause + 1:
                return status, body
            time.sleep(pause)
        return status, body


def _bolls_book_names(fetch: Fetcher, code: str) -> dict[int, str]:
    try:
        books = fetch.json("bolls", f"get-books/{code}/")
    except PassageError:
        return {}
    names: dict[int, str] = {}
    for b in books if isinstance(books, list) else []:
        if not isinstance(b, dict):
            continue
        book_id, name = b.get("bookid"), b.get("name")
        if isinstance(book_id, int) and isinstance(name, str):
            names[book_id] = name
    return names


def fetch_passage(
    fetch: Fetcher, ref_text: str, version_key: str, remove_line_breaks: bool = True
) -> Passage:
    parsed = parse_reference(ref_text)
    if parsed is None:
        raise PassageError(
            f'Couldn\'t read "{ref_text}". Use an English book name: "John 3:16", "John 3", '
            '"John 3:16-18" or "John 3:21-4:2".'
        )
    yv = versions.yv_id(version_key)
    collected: list[Verse] = []
    book_name = ""
    for ch in range(parsed.start_chapter, parsed.end_chapter + 1):
        lo = parsed.start_verse if ch == parsed.start_chapter else 1
        hi = parsed.end_verse if ch == parsed.end_chapter else 999
        if yv is not None:
            usfm = USFM_BOOKS[parsed.book_id - 1]
            data = fetch.json("youversion", f"bibles/{yv}/passages/{usfm}.{ch}", {"format": "html"})
            data = data if isinstance(data, dict) else {}
            book_name = book_name or book_name_from_reference(str(data.get("reference") or ""))
            for v in parse_yv_html(str(data.get("content") or ""), not remove_line_breaks):
                if v.verse <= hi and (v.end_verse or v.verse) >= lo:
                    collected.append(Verse(ch, v.verse, v.text))
            continue
        rows = fetch.json("bolls", f"get-text/{version_key}/{parsed.book_id}/{ch}/")
        for v in rows if isinstance(rows, list) else []:
            if not isinstance(v, dict):
                continue
            number = v.get("verse")
            if not isinstance(number, int) or isinstance(number, bool) or number <= 0:
                continue
            text = clean_verse_text(
                str(v.get("text") or ""),
                remove_line_breaks,
                superscription=parsed.book_id == 19 and number == 1,
            )
            if not text:
                continue
            if lo <= number <= hi:
                collected.append(Verse(ch, number, text))
    if not collected:
        raise PassageError("No verses found in that range.")
    if yv is None:
        book_name = (
            plain_book_name(parsed.book_id)
            if version_key in BOLLS_TITLED_BOOKS
            else _bolls_book_names(fetch, version_key).get(parsed.book_id, "")
        )
    book_name = book_name or book_display_name(parsed.book_id)
    if parsed.whole_chapter:
        reference = f"{book_name} {parsed.start_chapter}"
    elif parsed.start_chapter == parsed.end_chapter:
        reference = (
            f"{book_name} {parsed.start_chapter}:{parsed.start_verse}"
            if parsed.start_verse == parsed.end_verse
            else f"{book_name} {parsed.start_chapter}:{parsed.start_verse}-{parsed.end_verse}"
        )
    else:
        reference = (
            f"{book_name} {parsed.start_chapter}:{parsed.start_verse}-"
            f"{parsed.end_chapter}:{parsed.end_verse}"
        )
    return Passage(reference, book_name, collected)
