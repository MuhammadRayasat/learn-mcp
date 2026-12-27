# Release Review Rules (`REVIEW.md`)

Every release must satisfy these rules before deploying to production:
- [ ] No secrets committed (`.dev.vars` excluded from git).
- [ ] All tools return clear text in `content[0].text` **and** structured JSON in `structuredContent` (cross-client compatibility for both Claude and ChatGPT).
- [ ] Every background job carries a `TenantEnvelope` and re-checks live D1 membership/role.
- [ ] Destructive actions require confirmation tokens (`request_cancel_confirmation` → `tasks_cancel`).
- [ ] `npm run check:arch`, `npm run typecheck`, and `npm test` all pass.

