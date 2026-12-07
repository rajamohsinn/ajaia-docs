# Architecture note
**Stack:** Express + better-sqlite3 + vanilla JS SPA. Chosen for zero build step, one deployable process, and easy reviewer setup (no paid services).

**Data model:** `users`, `docs(owner_id, title, content HTML)`, `shares(doc_id, user_id, role view|edit)`. Access = owner, or a share row; roles ranked view < edit < owner and enforced in one `load(req,res,minRole)` helper so every route shares the same logic. Non-members get 404 (no existence leak), insufficient role gets 403.

**Content:** stored as sanitized HTML (allow-list of tags, no attributes), so formatting round-trips and stored XSS is blocked at write time.

**Upload:** `.txt` (escaped paragraphs), `.md` (marked), `.docx` (mammoth) all convert to HTML and create a new owned document; type/size validated.

**Prioritized:** correct access control, persistence, a coherent editing flow, tests on the risky logic (permissions, sanitization, upload).
**Deliberately cut:** real auth, real-time collaboration, version history, comments, a heavier editor framework.
**Tradeoffs:** `document.execCommand` is deprecated but reliable across browsers and keeps the app dependency-light; last-write-wins autosave (debounced 700ms) instead of OT/CRDT.
