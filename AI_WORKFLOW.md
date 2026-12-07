# AI workflow note
**Tools used:** Claude (chat) for scaffolding the full-stack app, tests and docs.

**Where AI sped me up:** generating the Express/SQLite boilerplate, the permission helper, the upload converters, the single-page UI and the test suite in one pass.

**What I changed / rejected:** <EDIT THIS: e.g. changed X, rejected Y — be specific and honest>. The first test run exposed a hanging test runner (open keep-alive connections) which I fixed with `--test-force-exit`; a shell brace-expansion bug dropped two files and was caught by running the tests.

**How I verified:** automated tests (permission matrix: no access/view/edit/owner, sanitization of `<script>`, upload accept/reject), manual run-through of the sharing flow with two users, and review of every route for validation and error handling. <EDIT THIS: add what you personally verified in the browser.>
