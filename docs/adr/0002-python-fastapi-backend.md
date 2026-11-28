---
status: accepted
---

# The backend is Python (FastAPI), the frontend is React

phyto was TypeScript throughout. OpenWorship's backend is written in Python with FastAPI, and the frontend stays React and TypeScript, because the maintainer wants a conventional separate backend in the language they prefer to read and review. FastAPI was chosen over Flask because it supports async properly and declares the shape of every request and reply, from which the frontend's TypeScript types are generated, so each data shape is defined once.

## Considered options

- **TypeScript backend inside Next.js.** One language and one project, and phyto's logic could run on either side. Rejected on maintainer preference.
- **Flask.** Rejected: async is bolted on, and request checking and type generation need extra libraries.

## Consequences

- phyto logic that the backend needs (for example song parsing) is rewritten in Python; logic that only the screen needs stays in TypeScript.
- Frontend API types are generated from the backend's OpenAPI description and never written by hand.
- The backend is stateless and host-neutral: it starts on Vercel's free plan, which is for non-commercial use, and must be able to move when paid plans are introduced.
