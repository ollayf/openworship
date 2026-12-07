# Decisions of 2026-12-08: one Present button, control from a phone, song lookup in a Set

Agreed with the repository's owner on 2026-12-08. Two streams build this in parallel, each on its
own branch from this commit, and a tester checks both on Dev. See `CONTEXT.md` for the terms.

The owner's goal, in their words: "I want it to be simple, just have one button. If you're offline
then it will just do the present, if you have internet and everything, then make it do online.
There shouldn't be two separate processes. The goal is for the experience to be seamless."

## Stream A: `feat/present-one-button`

### One button

- The Set card has one **Present** button. Signed in and online, pressing it also starts the
  **Live session** in the background, so Screens, phones and Followers can join. Signed out or
  offline, it presents on this computer only. "Go live" and "End session" leave the Set card, on
  the desktop and in the phone layout.
- For the person there is no difference between the two: presenting offline is the old Present,
  presenting online is the old Go live. If the computer was offline when it started and comes
  online partway, it starts the Live session then and sends its current slide.
- The Set card's buttons carry words: desktop `Edit`, `Present`, `Export` (and `Delete` in edit
  mode); phone layout `Edit`, `Present`.
- Inside Present: a `Share` button holds what the Go live dialog held (Screen link, Set link), and
  a QR code lets a phone join (below).

### Ending

- Present's top bar has an **End session** button: a red stop icon (a square in a circle) with
  the words, which asks first: "End the session? Screens go dark and phones stop controlling."
- Leaving Present (its back arrow, closing the tab, a reload, a crash) does not end the session.
  Opening Present on that Set again carries on the same session and the same Screen link. The
  six-hour rule still ends a forgotten session.
- Only the computer and the phone that are controlling see End session; a device that is only
  watching does not.

### Who controls

- At most **one computer and one phone** control a Live session at a time. They control together:
  either may change the slide, and every display follows the latest change, the computer that
  presents included.
- Tablets (iPad, including an iPad that reports itself as a Mac, and Android tablets: the app's
  `isTablet`) take the **phone** slot. They keep the layout they have today; only the control
  rule changes.
- Joining a free slot needs no question. When another device holds the slot, the joining device
  asks: "This Set is being presented from another computer. Take control / Just watch" (or
  "another phone").
- The device that loses its slot shows "Another computer took control" (or phone) with a **Take
  control back** button. A computer that loses control keeps its Output window showing the
  slides, so a projector never goes dark.
- **Just watch** shows only what is on screen now, like Output.

### The QR code

- Present (computer) shows a QR code to control from a phone.
- Whoever scans it while signed in as someone who may present this Set (the person, for a
  Personal workspace's Set; any **Member**, for a Group's Set) goes straight to the phone remote,
  with the prompt above only when another phone holds the phone slot.
- Anyone else, signed in or not, gets the Follower view on their phone: the whole Set's lyrics, the
  current slide marked, following along, with the viewer's own Chords switch, transpose and
  letters/numbers (as phyto's live page did). It works for as long as this Live session runs, even
  with the Set link switched off, and stops when the session ends. It has a small **Sign in to
  control** button.
- A signed-out visitor who presents gets no QR; in its place: "Sign in to show this on other
  screens or control it from your phone."

### Lost connection

- The computer keeps presenting on its own when the internet drops: its slides and its Output
  window keep working, only phones, Screens and the database stop hearing about it.
- Computer: a red broken-wifi icon in Present's top bar, "Offline: phones and Screens aren't
  updating". Never on Output or a Screen.
- Phone remote: the same icon at the top, "Not connected: your taps won't reach the screen"; its
  buttons are greyed until the connection returns, then it jumps to the current slide.
- When the computer reconnects, its current slide becomes everyone's slide (the projector is what
  the room sees); phone changes made meanwhile are replaced.
- The tester tries this on Dev and judges whether it is the clearest way to show it, with
  screenshots for the owner.

### Changing the Set mid-service

- Any change to the Set or its Items while presenting reaches Output, Screens, phones and
  Followers within about 2 seconds, without moving the current slide. If the slide on screen is
  itself deleted, it stays until the next slide change.

### Words and record

- `CONTEXT.md`: a **Live session** starts when an **Operator** presents a **Set** while signed in
  and online. A phone that controls is an **Operator** too, not a new kind of thing. New term
  **Catalogue**: every **Item** of one **Workspace**.
- ADR 0011, "Presenting starts the Live session", which changes ADR 0005's consequences (two
  controlling devices, the computer's slide wins on reconnect).

## Stream B: `feat/song-lookup-in-set`

### Song lookup when adding to a Set

- All three search boxes that add an Item to a Set (the desktop Set card in edit mode, Present's
  sidebar, the phone layout's Set) show, in this order: the person's matching Items, then results
  from the song lookup the Item editor uses (the built-in song list, then lrclib.net), then
  `New song "<query>"` as the last row. A lookup result with the same name as one of the person's
  Items is hidden.
- Clicking a lookup result makes a song Item with its words (and its chords, when the built-in
  list has them), adds it to the end of the Set, and it is in the **Catalogue** from then on.
  From the Set card and the phone layout it then opens the editor; Back returns to the Set. From
  Present's sidebar it stays in Present.
- A signed-out visitor may use it, as the editor's lookup today, with the same warnings.

### The phone remote does not scroll sideways

- The phone remote screen must not move left and right at any phone width. Fix the cause, and
  check every state of the remote at 360, 390 and 430 px wide.

### An Agent writes chords

- An **Agent** that makes a song can give it chords, inline in round brackets before the syllable,
  and the Follower view shows them with the Chords switch, transpose and letters/numbers, as for
  a song typed in the app. If the Agent writes chords but leaves out `content.chords`, the song
  still gets them shown.
