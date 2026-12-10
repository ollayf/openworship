import json
import textwrap
from typing import Any

from app.features.agents import layout
from app.features.items.content import CURRENT_FORMAT, DEFINITIONS, chords
from app.features.scripture import versions

TOPICS = ("song", "scripture", "message", "media", "set")

TWO_LINKS = (
    "The Preview link (from view) is for your person's own look at the work: private to whoever "
    "holds it, gone after an hour. The Set link (set_link) is for sharing the Set with other "
    "people, such as the band or the congregation: anyone holding it reads the whole Set with no "
    "account until it is switched off. Switch the Set link on only when your person asks to share "
    "the Set with others; when it is not clear which link they mean, give the Preview link and say "
    "the Set link can be switched on if they want to share the Set."
)
FOLLOWERS = (
    "A Follower (anyone who opens the Set link) sees the whole Set and, while the Set is live on a "
    "Screen, which Slide is current, following along as it changes."
)


def _wrapped(text: str, first: str, rest: str) -> str:
    return textwrap.fill(text, 99, initial_indent=first, subsequent_indent=rest)


OVERVIEW = """\
OpenWorship holds a Workspace's Items and Sets.
- An Item is a titled sequence of Slides of one kind: song, scripture (a passage), message or media.
- A Set is an ordered list of Items for one occasion. The same Item may be in many Sets.
- A Slide is one screenful. Slides are drawn 1920x1080; text is about {chars} characters a line
  and about {lines} lines fit before the text shrinks. Aim for 2 to 4 short lines a slide.

How to build a whole Set:
1. view (no id) to see what is already in the Workspace; reuse an Item rather than duplicating it.
2. create_item for each song, scripture passage and message that is missing.
3. create_set with the title and the Item ids in order.
4. view the Set's id: it gives the Preview link and lists each Item with its warnings (a long
   Set comes in parts: view it again with start). view an Item's id to read its Slides in words,
   fix every warning with update_item, and open the Preview link if you have a browser.
{two_links}

Rules:
- You can create, change and delete songs, scripture passages and messages, and Sets.
- You can read a media Item and put it in a Set, but you cannot create or change one,
  and you cannot add pictures or videos to anything (a YouTube video in a message is fine).
- For scripture never type the Bible's words: give the references and versions and the server
  fetches the words, exactly as the app does.
- update_item and update_set need the version number you last read. If someone saved in between,
  you are told so: view it again and redo your change on the new version.
- update_item and update_set keep the previous version for 30 days: the person can undo the
  change in Settings, Agent access. You cannot undo it yourself.
- delete_item and delete_set move things to Recently deleted. The person can restore them for 30
  days in Settings, Recently deleted; you cannot restore them yourself.
- Every Slide needs an id that is unique within its Item (any short text, such as "v1a"). The
  one exception is a message's {{"passage": "John 3:16"}} placeholder, which the server replaces
  with fetched verse Slides (see topic message).
- Your changes appear under your person's name.

Call guide with a topic ({topics}) for that kind's full shape and a worked example.
"""

RULES: dict[str, str] = {
    "song": """\
A song's slides are of kind "lyric" (and "blank" for an empty screen).
- lines: the lines shown, one string per line, 2 to 4 lines a slide.
- section: the part it belongs to ("Verse 1", "Chorus", "Bridge"). Consecutive slides with the
  same section form one section; give every slide its section.
- A part sung twice is written once; a Set can repeat it with its arrangement.
  view shows each Item's section keys ("Verse 1#0", "Chorus#0"): the section's name and which
  separate block of that name it is, counting from 0.
<chords>
- A song in several languages: set songLayout "multilang" and langs (the language codes in
  column order, such as ["en", "es"]), and give each lyric slide linesByLang instead of lines:
  one string per language, its lines joined by "\n", line N in one language being line N in
  every other (leave a line empty where a language has no words). The server makes lines and
  lineLangs from it, and the slide shows each language's lines in turn, as the app does. At most
  4 languages show at once; langsShown picks which. Codes: <langs>.
- Leave out fields you don't need. Don't set hiddenLangs.""",
    "scripture": """\
Don't write a scripture Item's slides yourself. Pass `scripture` to create_item:
  {"references": ["John 3:16-21"], "versions": ["ESV"], "verses_per_slide": 1}
- references: English book names: "John 3:16", "John 3", "John 3:16-18", "John 3:21-4:2",
  "1 Cor 13:4-7", "Ps 23", "Jude 3" (a lone number in a one-chapter book is a verse). Several
  references make one Item with several passages, in order; "John 3:16, 18" is two.
- versions: one, or two to show two versions stacked on each slide. Only the versions listed
  below load here; send what comes before the colon.
- verses_per_slide: 1 to 10 (at most 2 with two versions). Long verses read better at 1.
- The title is made from the passage as the app names it ("Psalms 23 KJV", "John 3:16-21 ESV");
  give `title` to choose your own. The words are what the version's source gives, exactly as
  the app would import them.
To change the words, call update_item with `scripture` again; to fix one slide by hand,
send the whole `content` back with your change.""",
    "message": """\
A message (a sermon or talk) mixes slide kinds. Its title names it in the catalogue and is not
shown as a slide: start with a "statement" point if you want a title slide.
- "point" with pointType "statement" (lines: one short line), "bullets" (title, lines as the
  bullets, listStyle "bullets" or "numbers") or "quote" (lines: the quote, attribution).
- "video" with videoSource "youtube" and youtubeId, and "blank". No pictures.
- Bible passages: don't type the verses. Where they belong in `slides`, put the placeholder
  {"passage": "John 3:16-17"} and pass `scripture` with the versions, such as
  {"versions": ["ESV"]}. The placeholder is not a Slide: it has exactly that one field, no id
  and no kind, and only create_item and update_item accept it, only in a message.
  Before the content is checked, the server replaces each placeholder with that passage's verse
  Slides: kind "scripture", an id the server makes, reference ("John 3:16-17 ESV"), lines,
  section, verses and importIndex (and linesByVersion with two versions).
  So the JSON Schema below has no "passage": it describes the message as it is stored and as view
  returns it, after the replacement. To add another passage later, send the content back with a
  new placeholder in it.
For a message, `scripture.references` is not used: the placeholders say where each passage goes.""",
    "media": """\
A media Item is a deck of pictures and videos uploaded in the app. You can view one and add it to
a Set, but you cannot create or change one.""",
    "set": """\
A Set has a title and its Items in order:
  create_set {"title": "Sunday 7 December", "items": [{"item_id": "<id>"}, ...]}
- An entry may carry arrangement: the Item's section keys in the order they are sung, for this
  Set only (["Verse 1#0", "Chorus#0", "Verse 2#0", "Chorus#0"]), and hidden_sections: section
  keys to skip. view lists each Item's section keys.
- hidden_sections hides a section every time it comes round; to skip it only once (such as the
  last chorus), give an arrangement without that one instead.
- update_set replaces the title and the whole list: send every entry you want to keep.
- Every Item must be in this Workspace and not deleted.
<two_links>
- set_link "on" (in create_set or update_set) switches on the Set's Set link and answers with its
  address. set_link "off" switches it off; your person can also switch it off in the app or in
  Settings, Agent access. update_set with only set_link still needs the version you read but
  leaves the version as it is. view of a Set says whether its Set link is on.
<followers>
- While a Set is live on a Screen and its Set link is on, set_link "off" is refused and nothing is
  changed; your person can switch it off in the app.""",
}
CHORD_RULES = "\n".join(
    [
        _wrapped(
            "Chords are optional. Write each one inline in round brackets, right before the "
            f'syllable it falls on, with no space: "{chords.EXAMPLE}". A chord is a letter A to G, '
            "then # or b if needed, then any of "
            f"{', '.join(chords.QUALITIES)} and numbers, then /bass if needed, such as "
            f"{', '.join(f'({c})' for c in chords.SAMPLES)}. Write # and b, not ♯ or ♭. Anything "
            "else in round brackets, such as (Chorus) or (x2), shows as words.",
            "- ",
            "  ",
        ),
        _wrapped(
            'content.chords {"key": "G", "display": "letters"} says which key the chords are '
            'written in. Leave it out and the server works out the key and sets "letters". '
            "Chords show on the Sheet page by default; a Follower can hide them, transpose them "
            "and show them as letters or numbers.",
            "- ",
            "  ",
        ),
        _wrapped(
            "In a song in several languages, write the chords in the first language's lines only.",
            "- ",
            "  ",
        ),
    ]
)
RULES["set"] = (
    RULES["set"]
    .replace("<two_links>", _wrapped(TWO_LINKS, "- ", "  "))
    .replace("<followers>", _wrapped(FOLLOWERS, "- ", "  "))
)

EXAMPLES: dict[str, dict[str, Any]] = {
    "song": {
        "kind": "song",
        "title": "Amazing Grace",
        "content": {
            "slides": [
                {
                    "id": "v1a",
                    "kind": "lyric",
                    "section": "Verse 1",
                    "lines": ["Amazing grace, how sweet the sound", "That saved a wretch like me"],
                },
                {
                    "id": "v1b",
                    "kind": "lyric",
                    "section": "Verse 1",
                    "lines": ["I once was lost, but now am found", "Was blind, but now I see"],
                },
                {
                    "id": "v2a",
                    "kind": "lyric",
                    "section": "Verse 2",
                    "lines": [
                        "'Twas grace that taught my heart to fear",
                        "And grace my fears relieved",
                    ],
                },
            ]
        },
    },
    "scripture": {
        "kind": "scripture",
        "scripture": {"references": ["Psalm 23"], "versions": ["KJV"], "verses_per_slide": 1},
    },
    "message": {
        "kind": "message",
        "title": "Living water",
        "scripture": {"versions": ["ESV"]},
        "content": {
            "slides": [
                {"id": "t", "kind": "point", "pointType": "statement", "lines": ["Living water"]},
                {"passage": "John 4:13-14"},
                {
                    "id": "b",
                    "kind": "point",
                    "pointType": "bullets",
                    "title": "Three thirsts",
                    "lines": ["For meaning", "For love", "For forgiveness"],
                    "listStyle": "numbers",
                },
                {
                    "id": "q",
                    "kind": "point",
                    "pointType": "quote",
                    "lines": ["You have made us for yourself, and our heart is restless..."],
                    "attribution": "Augustine",
                },
            ]
        },
    },
    "song_languages": {
        "kind": "song",
        "title": "Cristo, mi Señor",
        "content": {
            "songLayout": "multilang",
            "langs": ["en", "es"],
            "slides": [
                {
                    "id": "c1",
                    "kind": "lyric",
                    "section": "Chorus",
                    "linesByLang": {
                        "en": "Christ, my Lord\nYou are my song",
                        "es": "Cristo, mi Señor\nTú eres mi canción",
                    },
                }
            ],
        },
    },
    "set": {
        "title": "Sunday 7 December",
        "items": [
            {"item_id": "<song id>", "arrangement": ["Verse 1#0", "Verse 2#0", "Verse 1#0"]},
            {"item_id": "<scripture id>"},
            {"item_id": "<message id>"},
        ],
    },
    "set_link": {"id": "<set id>", "version": 1, "set_link": "on"},
}


LANGS = (
    "en", "ja", "ja-Hira", "ja-Latn", "zh", "zh-Hant-TW", "zh-Latn", "zh-Bopo", "yue-Latn", "ko",
    "ko-Latn", "ar", "id", "es", "pt", "fr", "de", "hi", "hi-Latn", "vi", "fil", "th", "ta", "ml",
    "ru", "uk", "pl", "nl", "it", "fa", "he", "sw", "am",
)  # fmt: skip

CONTENT_FIELDS: dict[str, tuple[str, ...]] = {
    "song": ("slides", "chords", "songLayout", "langs", "langsShown"),
    "scripture": ("slides", "versions", "scriptureImports", "versesPerSlide"),
    "message": ("slides", "versions", "scriptureImports"),
}
SLIDE_FIELDS: dict[str, tuple[str, ...]] = {
    "song": ("id", "kind", "section", "lines", "linesByLang"),
    "scripture": (
        "id", "kind", "section", "reference", "lines", "verses", "linesByVersion",
        "referencesByVersion", "importIndex",
    ),
    "message": (
        "id", "kind", "section", "title", "lines", "pointType", "listStyle", "attribution",
        "videoSource", "youtubeId", "reference", "verses", "linesByVersion",
        "referencesByVersion", "importIndex",
    ),
}  # fmt: skip


def _refs(node: Any) -> set[str]:
    if isinstance(node, dict):
        found = {node["$ref"].rsplit("/", 1)[-1]} if "$ref" in node else set()
        return found.union(*(_refs(v) for v in node.values()))
    if isinstance(node, list):
        return set().union(*(_refs(v) for v in node))
    return set()


def used_schema(kind: str) -> dict[str, Any]:
    model, _ = DEFINITIONS[kind]
    full = model.model_json_schema()
    defs = full.get("$defs", {})
    root = {k: v for k, v in full.items() if k != "$defs"}
    root["properties"] = {k: v for k, v in full["properties"].items() if k in CONTENT_FIELDS[kind]}
    slide = dict(defs["Slide"])
    slide["properties"] = {k: v for k, v in slide["properties"].items() if k in SLIDE_FIELDS[kind]}
    kept = {**defs, "Slide": slide}
    wanted: set[str] = set()
    todo = _refs(root)
    while todo:
        name = todo.pop()
        if name in wanted:
            continue
        wanted.add(name)
        todo |= _refs(kept[name])
    if wanted:
        root["$defs"] = {name: kept[name] for name in sorted(wanted)}
    return root


def shape(kind: str) -> dict[str, Any]:
    _, allowed = DEFINITIONS[kind]
    out: dict[str, Any] = {"format": CURRENT_FORMAT, "slide_kinds": sorted(allowed)}
    if kind in CONTENT_FIELDS:
        out["json_schema"] = used_schema(kind)
    return out


def overview() -> str:
    return OVERVIEW.format(
        chars=layout.chars_per_line(),
        lines=layout.lines_that_fit(),
        topics=", ".join(TOPICS),
        two_links=_wrapped(TWO_LINKS, "   ", "   "),
    )


NO_YOUVERSION = (
    "This server has no YouVersion key, so versions read from YouVersion (such as NIV, NASB and "
    "AMP, and every yv: key) do not load here."
)

PASSAGE_ENTRY: dict[str, Any] = {
    "send": {"passage": "John 3:16-17"},
    "with": {"scripture": {"versions": ["ESV"]}},
    "becomes": 'The passage\'s verse slides of kind "scripture", fetched by the server, each with '
    "an id the server makes. The content is checked against json_schema after this replacement.",
}


Readable = frozenset[int] | None


def version_list(readable: Readable, language: str | None) -> str:
    wanted = (language or "en").split("-")[0].lower()
    pool = versions.working(readable)
    here = [versions.described(v) for v in pool if versions.language(v).lower() == wanted]
    counts: dict[str, int] = {}
    for v in pool:
        if versions.language(v).lower() != wanted:
            counts[versions.language(v)] = counts.get(versions.language(v), 0) + 1
    head = f"Versions that load here in {wanted}" + (":" if here else ": none.")
    lines = [head, *(f"  {line}" for line in here)]
    if counts:
        lines.append(
            f"Versions in {len(counts)} other languages load here too. Call guide with topic "
            'scripture and language (a code such as "es", "zh" or "pt") to list one.'
        )
    if not readable:
        lines.append(NO_YOUVERSION)
    return "\n".join(lines)


def listed(readable: Readable, language: str | None) -> list[dict[str, Any]]:
    wanted = (language or "en").split("-")[0].lower()
    return [
        {
            "version": versions.send_as(v),
            "name": versions.title_of(v),
            "youversion": v.key if v.yv_id else None,
        }
        for v in versions.working(readable)
        if versions.language(v).lower() == wanted
    ]


def rules(name: str, readable: Readable = None, language: str | None = None) -> str:
    if name == "song":
        return RULES[name].replace("<langs>", ", ".join(LANGS)).replace("<chords>", CHORD_RULES)
    if name != "scripture":
        return RULES[name]
    return f"{RULES[name]}\n{version_list(readable, language)}"


def topic(name: str, readable: Readable = None, language: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"topic": name, "rules": rules(name, readable, language)}
    if name == "scripture":
        out["youversion"] = bool(readable)
        out["versions"] = versions.without_youversion() + [
            versions.yv_key(i) for i in sorted(readable or ())
        ]
        out["version_list"] = listed(readable, language)
    if name == "message":
        out["passage_entry"] = PASSAGE_ENTRY
    if name in DEFINITIONS:
        out["content_shape"] = shape(name)
    if name in EXAMPLES:
        out["example"] = EXAMPLES[name]
    if name == "song":
        out["example_languages"] = EXAMPLES["song_languages"]
    if name == "set":
        out["example_set_link"] = EXAMPLES["set_link"]
    return out


def render(
    name: str | None, readable: Readable = None, language: str | None = None
) -> tuple[str, dict[str, Any]]:
    if name is None:
        data = {
            "overview": overview(),
            "kinds": {k: {"slide_kinds": sorted(DEFINITIONS[k][1])} for k in DEFINITIONS},
            "examples": EXAMPLES,
        }
        text = overview() + "\nSlide kinds of each Item kind:\n"
        text += "".join(f"  {k}: {', '.join(v['slide_kinds'])}\n" for k, v in data["kinds"].items())
        text += "Examples (arguments to create_item, create_set and update_set):\n"
        text += json.dumps(EXAMPLES, indent=1, ensure_ascii=False)
        return text, data
    data = topic(name, readable, language)
    text = f"{data['rules']}\n"
    if name in EXAMPLES:
        text += "\nExample:\n" + json.dumps(EXAMPLES[name], indent=1, ensure_ascii=False) + "\n"
    if "example_languages" in data:
        text += "\nExample in two languages:\n" + json.dumps(
            data["example_languages"], indent=1, ensure_ascii=False
        )
        text += "\n"
    if "example_set_link" in data:
        text += "\nSwitching its Set link on (arguments to update_set):\n" + json.dumps(
            data["example_set_link"], indent=1, ensure_ascii=False
        )
        text += "\n"
    if "passage_entry" in data:
        text += "\nA passage entry:\n" + json.dumps(
            data["passage_entry"], indent=1, ensure_ascii=False
        )
        text += "\n"
    shown = data.get("content_shape", {})
    if shown and "json_schema" not in shown:
        text += (
            f"\nSlide kinds: {', '.join(shown['slide_kinds'])}. Content format {shown['format']}.\n"
        )
    if "json_schema" in shown:
        checked = (
            'after its {"passage"} placeholders are replaced, the content'
            if name == "message"
            else "the content"
        )
        text += (
            f"\nAllowed slide kinds: {', '.join(shown['slide_kinds'])}. Content format "
            f"{shown['format']}.\n"
            f"The fields a {name} uses, as JSON Schema (the server checks that {checked} has "
            "the stored shape; other fields view shows may be sent back unchanged):\n"
            + json.dumps(shown["json_schema"], ensure_ascii=False)
        )
    return text, data
