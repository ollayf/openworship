---
status: accepted
---

# Presenting starts the Live session

Going live used to be a second step after Present, with its own button on the Set card, so a person had to learn two ways to show a Set. The owner decided on 8 December 2026 that there is one button: Present. Signed in and online, presenting also starts the **Live session** in the background, so Screens, phones and Followers can join; signed out or offline it shows the Set on this computer only, as Present always did. A computer that starts offline starts the session when it comes online and sends its current slide.

During a session, at most one computer and one phone control it together. Either may change the slide and every display follows the latest change, the computer that presents included. Tablets take the phone's place. A device that finds its place taken asks "Take control / Just watch"; the device that loses its place says so and offers to take control back, and a computer keeps its Output window following the slides so a projector never goes dark. Leaving Present never ends the session: only End session, or the six-hour rule, does.

This changes ADR 0005's consequences, not its rule. The operator's device still changes slides locally and at once, and tells the backend afterwards; there are now two such devices.

## How it works

- Each browser keeps a device id in `localStorage`. `POST /sets/{id}/live` with the device and its place (`computer` or `phone`) starts the session or joins it; the answer is `yes`, or `ask` when another device heard from in the last 30 seconds holds that place. `POST /live/{id}/control` with `take` moves the place.
- A controlling device sends `POST /live/{id}/beat` every 1.5 seconds. The answer carries the current slide and its `seq`, whether the device still holds its place, and a fingerprint of the Set and its Items. A device adopts a newer slide without sending it back, and reloads the Set when the fingerprint changes.
- `PUT /live/{id}/state` with a device is refused when that device no longer holds a place, and the server numbers it after the newest report, so the latest report to arrive wins. A report without a device is refused once any device holds a place; it is still taken, by the highest `seq`, while none does.
- The QR code in Present carries `/live/<join code>`, a code apart from the Screen link's. Someone who may present the Set gets the phone remote; anyone else gets the Follower view of that session, read only, for as long as it runs, whatever the Set link.

## Consequences

- When the computer reconnects after the internet drops, its current slide becomes everyone's slide; slide changes a phone made meanwhile are replaced. This holds too when Present was opened, or reloaded, while offline. A phone without a connection cannot change slides: its buttons are greyed until the connection returns, a tap that could not be sent is dropped, not sent later, and on reconnecting the phone shows the session's slide. A request with no answer after 5 seconds counts as no connection.
- Two devices can no longer silently fight over the slide: a device that lost its place is refused, and says so.
- A device that stays silent for 30 seconds keeps its place until another device of the same kind joins, which then takes it without asking.
- Each controlling device sends a request every 1.5 seconds during a service; the stored slide and the slots are one row per session.
- The Set card no longer has Go live or End session; the Share dialog, with the Screen link and the Set link, lives in Present.

## Note of 13 December 2026: the join code is no longer kept apart

Since the phone's three views (`docs/decisions/2026-12-13-phone-three-views-and-projection-box.md`), the public Screen and Sheet views return the session's three codes (projection, sheet and join), so a phone can switch between them and reach the Remote. Anyone holding the Projection link or the Sheet link can now learn the join code. The paragraph above about "a code apart from the Screen link's" describes how it was before.

This is safe because the join code grants nothing by itself. `GET /live/join/{code}` needs a signed-in person and only answers whether that person may control. Every call that changes something (start, control, beat, release, state, end) loads the session through the Workspace's membership check, so a signed-out person or a non-Member can change nothing with any of the three codes, and what `/live/<join code>` shows them, the Follower view, is what the Sheet link already shows. The review of pull request #70 checked this.
