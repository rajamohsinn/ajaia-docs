# Ajaia Docs — lightweight collaborative document editor

Node/Express + SQLite backend, no-build vanilla JS frontend (contenteditable rich-text editor).

## Run locally
```bash
npm install
npm start          # http://localhost:3000
npm test           # automated tests (in-memory SQLite)
```
Requires Node 18+. Data is stored in `data.db` (override with `DB_FILE`, port with `PORT`).

## Test accounts (seeded, no password)
`alice@example.com`, `bob@example.com`, `carol@example.com` — pick one on the sign-in screen.

**Sharing demo:** sign in as Alice → New document → type something → Share with `bob@example.com` (Can view / Can edit) → "Switch user" → Bob. The doc appears under "Shared with me" with a role badge; view-only users get a read-only editor.

## Features
- Create, rename (title field), edit, autosave, reopen documents
- Rich text: bold, italic, underline, H1/H2, paragraph, bulleted & numbered lists
- Upload `.txt`, `.md`, `.docx` (max 2 MB) → becomes a new editable document (limits shown in UI)
- Sharing by email with `view` or `edit` role; owner can change/remove access; Owned vs Shared badges
- SQLite persistence; HTML content sanitized server-side
- Validation + error handling (400/401/403/404, upload type/size limits, toast errors in UI)

## Deploy (Render, free)
New Web Service → connect the repo → Runtime **Docker** (uses `Dockerfile`) → deploy. Note: on free tiers the filesystem is ephemeral, so data resets on redeploy (seed users are recreated automatically). For durable data mount a disk and set `DB_FILE=/var/data/data.db`.

## Limitations / next steps
Mock auth only; no real-time collaboration (last write wins); `execCommand` editor (a Tiptap/ProseMirror editor would be next); no version history.
