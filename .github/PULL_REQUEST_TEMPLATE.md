## Summary

<!-- What changed, and why? Link the issue or architecture note if there is one. -->

## Scope

- [ ] The change is limited to the functional scope stated above.
- [ ] No unrelated product changes, generated output or reference material are included.

## Automated tests

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test` (unit and integration)
- [ ] `npm run build`
- [ ] Playwright E2E (`npm run e2e -w @civitas/web`) when UI or browser behaviour changed

## Tenant isolation and authorization

- [ ] Every new or changed query, mutation, cache key, event, storage path and realtime topic is tenant-scoped.
- [ ] Permissions are enforced server-side, not only hidden in the UI.
- [ ] RLS or cross-tenant boundary tests were added or updated.

## Data and contracts

- [ ] Database migrations are included and reviewed.
- [ ] API and event changes are backward compatible, or the compatibility impact is described.
- [ ] No secrets, credentials, personal data or customer data are included.

## UI and accessibility

- [ ] Semantic HTML, labels, keyboard support and visible focus were checked.
- [ ] Screenshots or browser evidence are attached for UI changes.

## Performance

- [ ] The effect on queries, payload size, caching, realtime fan-out or worker load was considered.

## Notes for reviewers
