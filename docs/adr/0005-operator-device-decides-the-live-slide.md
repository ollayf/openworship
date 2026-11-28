---
status: accepted
---

# During a live session the operator's device decides the current slide

Everywhere else the backend is the authority (ADR 0001), but a live session is the exception: the operator's device loads the whole Set, with its images, when the session starts, changes slides locally and at once, and tells the backend afterwards so that remote Screens follow. We chose this so that the operator's computer and its projector window keep working when the internet drops in the middle of a service, which is the one failure that happens in public. The backend never has to approve a slide change.

## Consequences

- If the connection drops, remote Screens freeze on the last slide they received and catch up when it returns.
- The backend stores the last reported slide so that a Screen joining late gets it; that stored value can briefly lag the operator.
- A page reload or a cold start while offline still fails. Saving the app and opened Sets on the device is a later addition that this rule makes possible without a redesign.
- Connecting devices directly without a network is out of scope for the web app and belongs with an installed app.
