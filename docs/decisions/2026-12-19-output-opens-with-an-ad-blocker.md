# Output opens with an ad blocker on

19 December 2026. The owner reported that pressing Output in Present did nothing on Dev, and chose the fix: Output opens in a tab when its window is stopped. How it is built was settled while building it, after a review of a first version.

## What was found

The AdBlock extension carries a rule that names `vercel.app` and cancels every `window.open` call on a page there. The call returns nothing, no window is created, and the browser shows no blocked-pop-up sign. Dev and Prod both live on `vercel.app`, so the Output button was dead for anyone with that extension. A new install of AdBlock in an empty Edge profile cancels the call on Dev within seconds, so the rule is not particular to one machine.

## What was decided

- Pressing Output still asks for the sized window first. When the call is cancelled, Present follows a link to `/output` that opens in a new tab. A page opened that way is not a `window.open` call, so the rule does not touch it.
- Output stays a button. A first version made it a real link, and that changed three things nobody asked for: Space no longer opened Output, a middle click opened a tab while offline, and the UAT scripts no longer found the button.
- The sized window is now opened without `noopener`, because with it the call returns nothing whether or not a window opened. Output must still run apart from Present: in one browsing group they share a thread and a process, and Output stopped for as long as Present was busy and went down with Present's tab. So `/output` is served with `Cross-Origin-Opener-Policy: same-origin`, which cuts the window off from Present when it loads. The header is set in `vercel.json`, and the Local dev server reads it from there.

## What is left as it is

- The Output window starts with a copy of what Present keeps in the tab's own storage (hidden sections, arrangements, where Back goes). Output reads none of it.
- A blocker that answers `window.open` with a fake window instead of nothing would still leave Output unopened. None was found doing this.
