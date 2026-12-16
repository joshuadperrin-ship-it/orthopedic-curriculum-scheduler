# Scheduler release check · 16 December 2026

The current decision is to retain staging. The production site, database and subscriptions have not been changed. The deployed staging calendar and versioned schedule matched on date, conference ID, category, title and format across 417 dates. The published staging feed contained 343 events and remained at revision 1.

## Curriculum findings

- Five physical examination workshops are scheduled each year. The six-session target remains unresolved after the general trauma workshop was removed. Keep that workshop excluded. If six remain required, select an additional topic before consuming a reserve.
- The 2027 review sessions run October 13–28 and the 2028 sessions October 11–26. Each covers 16 calendar dates inclusive. A strict 14-day limit conflicts with the current placement. The generator presently considers 21 days. Obtain local exam dates before revising. Keep the review dates provisional.
- Ten grand rounds each year are unassigned. Include the embedded clinical sessions when allocating two to three per chief. Verify against the actual roster.
- December 21, 2028 and June 21, 2029 are third Thursdays during breaks. Both linked meetings are omitted in each case. July 14, 2027 is the approved exception.
- Each year has nine reserves and 109 teaching dates. Confirm the reserve allocation before changing teaching capacity.

## Reproducible checks

Run these from candidate with Node 24. Install @electric-sql/pglite@0.6.3 into a temporary prefix for the disposable PostgreSQL test. Set NODE_PATH to its node_modules directory. Use only trusted exports. Never commit a real scheduler backup, private subscription link or identity data.

```sh
node tests.cjs
node readiness.cjs
node readiness.cjs /secure/path/export.json --strict
python handoff-test.py
```

The audit accepts a raw schedule, wrapped backup or single scheduler_state export. Without a file it audits the checked-in seed. Strict mode returns nonzero for outstanding review items as well as hard errors. The handoff test uses fixture identities in memory. It does not touch a hosted account or feed.

## Before any production change

1. Preserve the current release commit, export the live draft, and obtain a protected backup of the production database including legacy RPC definitions, access policies and feed configuration. Record the published revision and event count. Keep originals outside the repository.
2. Rehearse against a separate restored copy. Compare block ordering, permanent IDs, archived items, settings, lab associations and event-level data before and after. Stop on unresolved differences. The original production export has not been supplied or restored here.
3. Reconcile legacy scheduler_state, save_schedule and calendar URLs with the candidate's separate schema and RPCs. The candidate refuses the existing production project by design. Do not deploy staging credentials, users or configuration to production. Preserve the established subscription URL or arrange explicit subscriber migration.
4. Confirm incoming and outgoing named administrators and test access before revocation. Validate one edit through browser reload, subscriber refresh after a change and exact recovery. The automatic test covers feed identity and contents, not Google's later polling.
5. Require explicit production approval before changing anything live. During cutover retain the previous application, original data and feed until all checks pass. If checks fail, freeze edits, capture any new changes, restore the previous site and feed routing, verify the original revision and reconcile pending changes before reopening editing. Do not restore a database over newer edits.
