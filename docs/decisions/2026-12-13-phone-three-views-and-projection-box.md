# Decisions of 2026-12-13: three views on a phone, and a Projection link with no box

Agreed with the repository's owner on 13 December 2026. One stream builds this, on
`feat/phone-three-views`. See `CONTEXT.md` for the terms.

The owner's goal, in their words: "I want a way that the phone can toggle between screen mode,
sheet mode, or remote mode easily. Remote mode obviously gated by the fact that you need to sign in
to prove that you're the owner."

## The Projection link opens straight on the Slide

- The "Connect a screen" box is gone for everyone, and with it the "Add to Home Screen" steps.
  The owner: "assume users already know this, I don't need this page".
- Nothing makes the page full screen by itself. The browser's own full screen still works.
- The box's Close button was the tap a browser needs before it plays a video with sound. Now the
  first tap, click or key press anywhere on the page counts, silently. Only when a video Slide is
  showing on a page nobody has touched yet does one line show over it: "Tap to enable video
  playback". The Output window already behaves this way.

## Three views of a Live session on a phone or tablet

| View | What it shows | Who controls |
| --- | --- | --- |
| **Remote** | Today's remote: the Slides of the Set, to tap | This phone, as an **Operator** |
| **Screen** | The current Slide only, as the audience sees it | Nobody |
| **Sheet** | The whole Set with chords and pins, the current Slide marked | Nobody |

- The **Screen** view is the page the **Projection link** opens, and the **Sheet** view is the page
  the **Sheet link** opens. A phone in the Screen view counts as a **Screen**, as it does today.
- A three-bar menu button at the top left switches between them. The menu lists the views the
  person is not on, in the order Remote, Screen, Sheet. It is the drop-down the Sheet page already
  has, not a panel that slides in.
- On the Screen view the button is hidden, appears when the screen is tapped, and hides again
  after 3 seconds, so a phone cabled to a TV shows only the Slide.
- On the Remote the menu button takes the Back arrow's place, and "Home" is a menu entry. Share,
  End session and Disconnect stay where they are. The Screen view offers "Home" to a signed-in
  person as well.
- The switch is for phones and tablets only. On a computer the Projection link and the Sheet link
  are unchanged, and a TV or laptop showing the Projection link gets no menu.

## Who sees which entry

- Everyone, signed in or not, switches between Screen and Sheet, whichever link they came by. On
  a phone the two links are two doors into the same views. The owner accepted that someone given
  only the Projection link can read the whole Set, and the other way round.
- Signed out, the menu lists "Remote"; it leads through sign-in and lands in the Remote for that
  Set, as the QR code in Present does.
- Signed in and allowed to present the Set (a **Member** of its **Workspace**), "Remote" opens the
  Remote.
- Signed in and not allowed, there is no "Remote" entry.
- The server still decides who may control. Nothing reached through a link can change anything.

## Control

- Only the Remote view controls. Leaving it for the Screen or the Sheet gives up control at once,
  and the **Live session** keeps running. Today a phone that stops keeps its place for up to 30
  seconds; a new server call frees it straight away, so another phone can take control without
  being asked. Disconnect frees it the same way.
- Going back to the Remote takes control again. It asks first only when another phone took control
  meanwhile, with today's "Take control / Just watch" question.
- A computer's place is not changed by any of this.

## Not in this round

- The slow Output behind a phone remote. Diagnosed on 12 and 13 December: when the Present tab's
  listener drops, it never joins again, and Output follows through the 1.5-second check. The owner
  put the fix off and reloads Present meanwhile.
- The Set screen's List / Phone / Desktop switch on the phone.

## Added after the first check, 13 December: a phone or tablet wide enough for the desktop layout

The lead's choice, made while fixing what the first check found; the owner was not asked and is
to confirm it. A phone held sideways is wide enough for the desktop layout, and pressing Remote
sent it to Present in the computer's place, where it asked to knock the real computer out. On a
tablet, Present had no menu and kept the phone place for 30 seconds after it was left.

1. **A phone or a tablet always takes the phone place**, in any layout and either way up. Only a
   computer takes the computer place. (Before, a tablet did; a phone held sideways did not.)
2. **Where the desktop layout shows (a tablet, a phone held sideways), Present is that device's
   Remote**, as it already was for a tablet. This keeps the app's one rule that width picks the
   layout.
3. **On a phone or tablet, Present's top bar carries the same three-bar menu** in place of its
   Home button, listing Screen, Sheet and Home.
4. **A phone or tablet that leaves Present frees the phone place at once**, whichever way it
   leaves. Coming back takes it again, and asks only when another phone or tablet took it.
5. **A computer is unchanged** in all of this: no menu, and leaving Present frees nothing.

"Phone or tablet" is the rule the Projection page already used for its menu: an iPhone, iPad or
iPod, a touch screen that reports a Mac (an iPad), or any Android device. The app's tablet test,
which picks a tablet's layout, counts only devices this rule already counts, so the two never
disagree on whether a device is a computer.
