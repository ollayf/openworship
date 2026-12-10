# Decisions of 2026-12-10: Sheet and Projection links, chords without a switch, the Output window, UAT

Agreed with the repository's owner on 2026-12-10. Four streams build this in parallel, each on its
own branch from this commit, and a tester checks everything on Dev afterwards. See `CONTEXT.md` for
the terms. Where this record and older text disagree, this record wins.

The owner's words are quoted where they settle a point.

## Stream `links`: `feat/sheet-and-projection-links`

### Two links, both made by presenting

- A **Live session** has two links: a **Sheet link** and a **Projection link**. "You should have
  two links by default. One link is sheet link, one is presenter link"; the second was then named
  **Projection link** because "Presenter" is a word `CONTEXT.md` avoids.
- Both are treated the same way: "every time you present the links will change. But you should
  treat both links in the same way." Each Live session gets a new pair when it starts, and both
  stop working when it ends. Opening Present again on a session that is still running carries on
  with the same pair.
- There is no on and off, no "Turn on link", no "Turn off link", no "New link" and no "Your link is
  off" state: "once I click share, it's automatically on. There's no need to have any difference
  from a user experience perspective."
- Links are not for preparing ahead: "just assume that it won't be used for preparation." So a Set
  that is not being presented has no links, and the Share button exists only where a Live session
  runs: in Present on a computer, and on the phone while it controls. The "Share set" buttons on
  Home and on the phone's Home go.
- The permanent Set link is gone. Addresses handed out before this change stop working; they open
  a page that says the link has ended. This is accepted.
- The Share dialog shows the two links, each with its name, Copy and a QR code, and nothing else to
  decide.
- An Agent can no longer switch a link on or off, because a link needs a Live session and an Agent
  may not present. The option leaves the Agent tools and the guide.
- The QR code in Present that lets a phone control (`/live/<join code>`) stays as it is.

### What each link opens

- The **Projection link** opens what the Screen link opened: the current Slide only, lyrics only,
  for a projector or a second display. No chords, no controls.
- The **Sheet link** opens the Follower page: the whole Set, each song on one scrolling page with
  its section labels, the current section marked and scrolled to while the session runs. Chords
  show by default; the reader can hide them, change the key and switch letters and numbers on their
  own device, and none of that is saved to the Set.
- The addresses are `/sheet/<code>` and `/projection/<code>`. `/screen/<code>` leads to the same
  page as `/projection/<code>`, so a session running during the release keeps its Screens.
  `/follow/<code>` and `/g/<token>` open the "link has ended" page.

### Pins on the Sheet page

- A reader may pin up to two sections of a song, such as Chorus 1 and Bridge 1.
- Each section's label on the sheet has a pin icon: press to pin, press again to unpin. Each pinned
  panel also has its own unpin control.
- Pinning a third section replaces the one pinned first.
- A pinned panel shows the whole section, not only its first Slide, and is in step with the sheet:
  the same chords on or off, the same key, the same letters or numbers.
- Pins belong to one song and are remembered in that browser only. Nothing behind a link changes
  the Set.
- The mark on the current section and the scroll to it stay as they are. Pinned panels do not move.
- Layout: "just make it two rows … keep it simple."
  - Wide screens, and a phone held sideways: the sheet on the left as one scrolling column, the
    pinned panels on the right as two rows. One pin takes the whole pinned area.
  - A phone held upright: the pinned panels on top, one above the other, staying put while the
    sheet scrolls under them. Together they take at most half the screen, and a long section
    scrolls inside its panel.
  - Nothing pinned: the sheet takes the whole screen.
- Pins are on the Sheet page only, including the Follower view reached through Present's QR code.
  They are not in Present's Mobile view or in the Share dialog's preview.

### Names

- `CONTEXT.md` changes: **Set link** becomes **Sheet link**, **Screen link** becomes **Projection
  link**. **Screen**, **Follower** and **Operator** keep their names.
- The words on screen, the docs and the names in code that mean these two links follow. The older
  names inside the frontend (`gathering` for a Set, `set` for an Item) are left alone.

## Stream `chords`: `feat/chords-without-switch`

- The song editor has no Chords switch: "in the editor I don't think you should need to turn on
  chords. If the chords exist, then you should just have that."
- A song has chords when at least one chord is in its lines. The saved `chords.hidden` setting is
  no longer read or written anywhere; documents that carry it stay valid.
- Songs brought in by the search box show their chords at once.
- The key and letters-or-numbers controls show when the song has chords.
- A song without chords shows a notice inside the editor's chord panel, on the same page, with no
  link out: that the song has no chords yet, that a chord is typed in round brackets just before
  the word it lands on, a small worked example showing the typed line and how it looks, and that a
  pasted chord sheet is picked up. It has a "Don't show again" that hides it on that device.
- The Sheet page shows chords by default (see above). The reader's own choice is remembered in
  their browser.
- Output and the Projection page stay lyrics only.
- "Lines per slide": plain pasted lyrics are divided by the setting, as a pasted chord sheet and a
  song from the search box already are. Typed lines stay as typed, and the arrows divide them.

## Stream `output`: `fix/output-follows-present`

- **The Output window must follow Present without a click.** The owner: "I have to click on the
  output window locally whenever I make a change of the slides for it to be updated … I only
  started noticing this when I created a new set and then I moved to the set, started presenting
  it." Two causes are suspected and both are fixed: the browser treats the Output window as hidden
  and stops painting it, and the Output window lacks an Item that Present has and keeps the old
  Slide without saying so. A test opens Output with the real button and presents a second Set
  after a first in the same browser.
- **The arrow keys cross Items on a computer**, as the phone remote already does: → on an Item's
  last Slide goes to the next Item's first Slide, ← on the first Slide goes to the previous Item's
  last, and both stop at the ends of the Set.
- **There is no Clear button, on purpose.** Stop (Esc) fades to black. The clear code that nothing
  calls is deleted.
- **The signed-out phone front page gets the Updates link** the desktop front page has.
- **Muse is the first and default way to connect an Agent**: "I put Muse in front, so Muse is the
  default method. Make that method very simple, very clear." Settings → Agent access → "Set up your
  agent" opens on a Muse tab, ahead of Claude Code, Codex, Claude Desktop and Cursor. Muse has no
  field for a connector's address, so the tab gives a message to paste into Muse's chat that
  carries the address and the Agent key. The owner tries it once on Dev.

## Stream `uat`: `feat/uat-suite`

- The UAT Suite (`uat/suite.yaml` and its scripts, for the `uat` plugin) is brought up to date
  with `develop` and merged into it.
- Out-of-date Cases are corrected now: going live, the Screen link, Present's "nothing is live
  yet", and the Message Case.
- The owner's rulings on what the Runs of 8 December found:
  - Message slides under Scripture → "Add a point": intended. The Case changes.
  - No Clear button: intended (above). The Case changes.
  - → on a song's last Slide did not move on: a bug, fixed in stream `output`.
  - No Updates on the phone: there was never a tab; the front page lacked the link, fixed in
    stream `output`. The Case is corrected.
  - "Lines per slide: 2" gave four lines: plain pasted lyrics are a bug, fixed in stream
    `chords`; typed lines are intended, and the Case presses the arrows.
- New Cases cover everything in this record: both links, pins, chords without a switch, the
  no-chords notice, Share with nothing to switch on, the Muse tab, and Output following a second
  Set.
- After the other three streams are merged: a full Run on Local with `uat:self-fix`. After the
  deploy: a full Run on Dev, beside `e2e/run-all.mjs`. The `app-walkthrough` skill is left as it is.

## How the work lands

- Each manager works on Local in its own worktree, runs `check-commit`, commits on READY on its
  branch, opens a pull request into `develop` and merges it once CI is green. Nobody touches
  `main`.
- A tester then runs the UAT Suite and `e2e/run-all.mjs` on Dev, with a separate fixer.
