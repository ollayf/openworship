---
status: accepted
---

# An Item's content is one checked document, not rows per slide

An Item is stored as one row: ordinary columns for what the database must search and enforce (workspace, kind, title, timestamps, version number) and one JSON column holding its slides and settings. We chose this over a row per Slide or tables per kind because an Item is always loaded, edited and saved as a whole, and because the kinds differ too much to share columns. The backend defines the document's shape for each kind, rejects anything that does not fit, and stamps it with a format number so older documents can be upgraded; phyto used the same layout with no checking, which is what went wrong there.

## Consequences

- The database cannot query individual Slides. Lyric search uses a separate searchable text column derived from the document on save.
- Two people saving the same Item at once are not merged: the save carries the version number it started from, and the second save is refused.
- A new feature for one kind is a change to that kind's document definition and a format number bump, not a table change.
