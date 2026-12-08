import re
from collections.abc import Iterable

KEYS = ("C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
QUALITIES = (
    "m", "min", "maj", "M", "sus", "add", "dim", "aug", "alt", "dom", "no", "+", "-", "°", "ø", "Δ",
)  # fmt: skip
NOTE = r"[A-G](?:#{1,2}|b{1,2})?"
QUALITY = "(?:" + "|".join(re.escape(q) for q in QUALITIES) + r"|\d+|#\d+|b\d+)*"
EXAMPLE = "Amazing (G)grace how (D/F#)sweet the (G)sound"
SAMPLES = ("G", "F#m", "Bb", "Am7", "Dsus4", "Cmaj7", "Cadd9", "D/F#")
TOKEN = re.compile(rf"^({NOTE})({QUALITY})(?:/({NOTE}))?$")
BRACKETED = re.compile(r"\(([^()]*)\)")

_NATURAL = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
_SCALE_STEPS = (0, 2, 4, 5, 7, 9, 11)
_DEGREE_QUALITY = ("major", "minor", "minor", "major", "major", "minor", "dim")
_MINOR = re.compile(r"^(m|min)(?!aj)")
_DIM = re.compile(r"dim|°|ø")


def is_chord(token: str) -> bool:
    return bool(token) and not re.search(r"\s", token) and TOKEN.match(token) is not None


def chords_in(line: str) -> list[str]:
    return [m.group(1) for m in BRACKETED.finditer(line) if is_chord(m.group(1))]


def strip(line: str) -> str:
    return BRACKETED.sub(lambda m: "" if is_chord(m.group(1)) else m.group(0), line)


def has_chords(lines: Iterable[str]) -> bool:
    return any(chords_in(line) for line in lines)


def _pitch(note: str) -> int:
    p = _NATURAL[note[0]]
    for ch in note[1:]:
        p += 1 if ch == "#" else -1
    return p % 12


def guess_key(lines: Iterable[str]) -> str | None:
    parsed: list[tuple[int, str]] = []
    for line in lines:
        for chord in chords_in(line):
            m = TOKEN.match(chord)
            if m is None:
                continue
            quality = m.group(2) or ""
            kind = "minor" if _MINOR.search(quality) else "dim" if _DIM.search(quality) else "major"
            parsed.append((_pitch(m.group(1)), kind))
    if not parsed:
        return None
    if len(parsed) == 1:
        return KEYS[parsed[0][0]]
    total = len(parsed)
    counts: dict[int, int] = {}
    for root, _ in parsed:
        counts[root] = counts.get(root, 0) + 1
    first, last = parsed[0][0], parsed[-1][0]

    def fit(tonic: int) -> float:
        matched = 0
        for root, kind in parsed:
            step = (root - tonic) % 12
            if step not in _SCALE_STEPS:
                continue
            want = _DEGREE_QUALITY[_SCALE_STEPS.index(step)]
            if want == "dim" or want == kind:
                matched += 1
        return matched / total

    best, best_score = 0, float("-inf")
    for tonic in range(12):
        score = fit(tonic) * 100
        if first == tonic:
            score += 4
        if last == tonic:
            score += 1
        score += counts.get(tonic, 0) / total * 2
        if first == (tonic + 9) % 12:
            score += 2
        if score > best_score:
            best, best_score = tonic, score
    return KEYS[best]
