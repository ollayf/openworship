---
status: accepted
---

# Agents reach a Workspace with an Agent key and eight tools

A person can let an Agent build content for them. The backend serves the Model Context Protocol at `/api/mcp` over stateless HTTP. The Agent presents an Agent key: made in Settings, shown once, stored only as a hash, tied to one person and one Workspace, and valid until switched off. Anyone may make a key for their Personal workspace; in a Group only the Owner and Admins may. A key acts as its person with their current rights in that Workspace, and losing the role, leaving or being removed switches the key off for good: someone who is made an Admin again or rejoins makes a new key. A Group's Owner sees every live key in the Group, with its person's name, and can switch any of them off.

There are eight tools: `guide`, `view`, `create_item`, `update_item`, `delete_item`, `create_set`, `update_set`, `delete_set`. They call the same services the app's own routes call, so an Agent's content passes the same checks. For scripture the Agent gives a reference and a version and the backend fetches the words. Every call is counted against a per-person limit and logged without its content.

We chose a pasted key over an OAuth sign-in because it works the same Local and hosted, and with Claude Code, Codex, Cursor and Claude Desktop today; the claude.ai and ChatGPT apps need OAuth, which can be added beside the key later. We chose not to make pictures of Slides on the server: Slides are drawn in the browser, a second drawing engine would drift from what a Screen shows, and a headless browser on the server is heavy and unproven on our hosting. Instead `view` returns an Item's Slides in words, estimated warnings, and a Preview link that an Agent with its own browser can open; a Set's `view` lists its Items with their warnings and stays short.

We serve the protocol ourselves rather than through the official Python SDK. The SDK (2.3 when we checked, on 2026-11-30) only answers once its session manager's task group is running in the app's lifespan, even in its stateless mode, and nothing guarantees that lifespan runs on Vercel's serverless functions; it would also bring its own host checks and transport beside our routing. The part we need is small: one POST endpoint that answers JSON-RPC with plain JSON, keeps no session, never mints `Mcp-Session-Id`, refuses GET and DELETE with 405, and checks `Origin`. It speaks both eras of the specification on that one endpoint, the sessionless `2026-07-28` (`server/discover`, the `Mcp-Method` and `Mcp-Name` headers, `resultType`) and the earlier `initialize` handshake (`2025-11-25`, `2025-06-18`, `2025-03-26`), because today's clients still send either.

## Consequences

- An Agent cannot upload pictures, so it can read a media Item but not create one.
- An Agent cannot go live, or change Members or settings.
- An Agent cannot switch a link on or off. From 6 to 10 December 2026 it could switch a Set's Set link; since ADR 0012 both links belong to the Live session, which an Agent cannot start, and the switches it made stay listed in Recent changes by Agents.
- A `tools/call` with a key that was switched off, or whose person lost the right, is answered as a tool result saying so and that a new key is made in Settings, so the Agent can tell its person; every other refused call, and any key the server has never seen, answers 401.
- A `tools/call` refused by the call limit is answered as a tool result that carries `"status": 429`, `"code": "rate_limited"` and `retry_after`, not as an HTTP 429: the MCP specification puts failures the model should act on in the tool result and says nothing of 429, and a client given an HTTP 429 shows the model only its own transport error, which the model retries at once. Its text begins "Too many calls (429, rate limited)" too, because Claude Code shows the model only the text of a tool error; for the same reason a switched-off key's text begins "Refused (401, Agent key switched off)." Every other method keeps HTTP 429 with `Retry-After`.
- Delete means "move to Recently deleted", so an Agent's mistake can be undone for 30 days.
- `update_item` and `update_set` keep the version before the change for 30 days: for one Item or Set the earliest and the newest 19, and no copy over 2 MB, in which case the Agent is told the change cannot be undone. The key's person, or the Group's Owner, can undo it in Settings, Agent access; the undo is an ordinary save, asks first if the content was changed again since or is live on a Screen, and cannot itself be undone. An Agent cannot undo.
- An Agent without a browser never sees the real look of a Slide; the warnings are estimates.
- A Preview link shows its content to anyone holding it for an hour.
- The usage log holds who, which key, which Workspace, which tool, when, how long, how big, and the outcome; for an error, its kind, our message and the field at fault. It never holds what was sent.
