---
status: accepted
---

# No catalogue export or import

OpenWorship no longer exports a catalogue to a file or imports one. The owner decided on 2 December 2026 that the app does not need it. The home page's Export and Import, the `GET /workspaces/{id}/export` and `POST /workspaces/{id}/import` routes and the `.phyto` file reader are gone, and the Terms of Service no longer promise data portability.

Every **Item** and **Set** already lives in its **Workspace** on the server, a deleted one can be restored from Recently deleted for 30 days, and content reaches another **Workspace** by copying an **Item** into it. A file format that both builds must keep reading costs more than it gives.

## Consequences

- A person has no copy of their own catalogue outside the app. Deleting the account, or a **Group** they don't own, loses its content for them.
- Old phyto files, `.phyto` exports included, can no longer be brought in. The one-off phyto import was this same route reading phyto's format, so it went with it.
- Content still moves between **Workspaces** by copying an **Item**, pictures included. A **Set** still exports as a PDF or PowerPoint, and a PDF or PowerPoint still imports into a media **Item**.
- No database change: the import only wrote ordinary Items and Sets.
