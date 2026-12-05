import json
from typing import Any

from app.features.agents import layout
from app.features.items.content import CURRENT_FORMAT, DEFINITIONS
from app.features.scripture import versions

TOPICS = ("song", "scripture", "message", "media", "set")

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
4. view the Set's id: read each Slide in words, fix every warning with update_item, and open the
   Preview link if you have a browser.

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
- delete_item and delete_set move things to Recently deleted, where the person can restore them
  for 30 days.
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
- Chords are optional and go inline in round brackets before the syllable: "Amazing (G)grace".
  Set content.chords to {"key": "G", "display": "letters"} when you use them.
- Leave out fields you don't need. Don't set songLayout, langs or hiddenLangs.""",
    "scripture": """\
Don't write a scripture Item's slides yourself. Pass `scripture` to create_item:
  {"references": ["John 3:16-21"], "versions": ["ESV"], "verses_per_slide": 1}
- references: English book names: "John 3:16", "John 3", "John 3:16-18", "John 3:21-4:2",
  "1 Cor 13:4-7", "Ps 23", "Jude 3" (a lone number in a one-chapter book is a verse). Several
  references make one Item with several passages, in order; "John 3:16, 18" is two.
- versions: one, or two to show two versions stacked on each slide. <versions>
- verses_per_slide: 1 to 10 (at most 2 with two versions). Long verses read better at 1.
- The title is made from the passage as the app names it ("Psalms 23 KJV", "John 3:16-21 ESV");
  give `title` to choose your own. The words are what the version's source gives, exactly as
  the app would import them.
- content may add a template such as {"template": {"fontScale": 0.9}}.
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
- update_set replaces the title and the whole list: send every entry you want to keep.
- Every Item must be in this Workspace and not deleted.""",
}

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
    "set": {
        "title": "Sunday 7 December",
        "items": [
            {"item_id": "<song id>", "arrangement": ["Verse 1#0", "Verse 2#0", "Verse 1#0"]},
            {"item_id": "<scripture id>"},
            {"item_id": "<message id>"},
        ],
    },
}


def shape(kind: str) -> dict[str, Any]:
    model, allowed = DEFINITIONS[kind]
    return {
        "format": CURRENT_FORMAT,
        "slide_kinds": sorted(allowed),
        "json_schema": model.model_json_schema(),
    }


def overview() -> str:
    return OVERVIEW.format(
        chars=layout.chars_per_line(), lines=layout.lines_that_fit(), topics=", ".join(TOPICS)
    )


VERSIONS_WITH_YOUVERSION = """Use an abbreviation such as
  {examples}. Versions read from YouVersion work only when this server's YouVersion key may
  read them; "versions" lists every version that works here (a YouVersion one as its "yv:" key).
  Any other is refused: pick another."""

VERSIONS_WITHOUT_YOUVERSION = """This server has no
  YouVersion key, so versions read from YouVersion (such as NIV, NASB and AMP, and every "yv:"
  key) do not work here. Use only these: {working}."""

PASSAGE_ENTRY: dict[str, Any] = {
    "send": {"passage": "John 3:16-17"},
    "with": {"scripture": {"versions": ["ESV"]}},
    "becomes": 'The passage\'s verse slides of kind "scripture", fetched by the server, each with '
    "an id the server makes. The content is checked against json_schema after this replacement.",
}


Readable = frozenset[int] | None


def rules(name: str, readable: Readable = None) -> str:
    if name != "scripture":
        return RULES[name]
    said = (
        VERSIONS_WITH_YOUVERSION.format(
            examples=", ".join(f'"{v}"' for v in versions.examples(readable))
        )
        if readable
        else VERSIONS_WITHOUT_YOUVERSION.format(working=", ".join(versions.without_youversion()))
    )
    return RULES[name].replace("<versions>", said)


def topic(name: str, readable: Readable = None) -> dict[str, Any]:
    out: dict[str, Any] = {"topic": name, "rules": rules(name, readable)}
    if name == "scripture":
        out["youversion"] = bool(readable)
        out["versions"] = versions.without_youversion() + [
            versions.yv_key(i) for i in sorted(readable or ())
        ]
    if name == "message":
        out["passage_entry"] = PASSAGE_ENTRY
    if name in DEFINITIONS:
        out["content_shape"] = shape(name)
    if name in EXAMPLES:
        out["example"] = EXAMPLES[name]
    return out


def render(name: str | None, readable: Readable = None) -> tuple[str, dict[str, Any]]:
    if name is None:
        data = {
            "overview": overview(),
            "kinds": {k: {"slide_kinds": sorted(DEFINITIONS[k][1])} for k in DEFINITIONS},
            "examples": EXAMPLES,
        }
        text = overview() + "\nExamples (arguments to create_item / create_set):\n"
        text += json.dumps(EXAMPLES, indent=1, ensure_ascii=False)
        return text, data
    data = topic(name, readable)
    text = f"{data['rules']}\n"
    if name in EXAMPLES:
        text += "\nExample:\n" + json.dumps(EXAMPLES[name], indent=1, ensure_ascii=False) + "\n"
    if name in DEFINITIONS:
        checked = (
            'after its {"passage"} placeholders are replaced, the content'
            if name == "message"
            else "the content"
        )
        text += (
            f"\nAllowed slide kinds: {', '.join(data['content_shape']['slide_kinds'])}.\n"
            f"The server checks that {checked} matches this JSON Schema:\n"
            + json.dumps(data["content_shape"]["json_schema"], ensure_ascii=False)
        )
    return text, data
