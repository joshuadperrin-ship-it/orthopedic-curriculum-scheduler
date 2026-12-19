# Release candidate · offline preparation only

Nothing in this directory deploys a website or contacts Supabase. Keep the source branch separate from main. No production writes, account changes, calendar publication or paid resources are authorized by this rehearsal.

## Build and test

From candidate, use Node 24. Run node release/prepare.cjs with a new directory outside the checkout. The pages subdirectory contains only static assets, pinned to the project identified in the existing public config. The generated schema.sql is separate from web assets. Never serve or commit private migration data.

Run node release/test.cjs with a local, trusted curriculum.json path. NODE_PATH must contain @electric-sql/pglite 0.6.3. An optional second path supplies reviewed calendar/index.ts source to test the formatter locally with dummy environment variables and an in-memory transport. Do not run unreviewed code. The embedded database models the observed table columns and roles. It does not reproduce all live grants, triggers or the body of calendar_feed.

## Compatibility boundary

The release keeps the existing calendar Edge function, calendar_feed RPC and production feed token. A separate wsu_v2 schema and wsu_v2_request RPC own drafts, revision history and membership. The staging build still rejects the production project. The builder changes only specific interface/configuration markers and verifies that structured teaching data remains unchanged.

The first import must specify a confirmed existing editor as administrator. The initialize helper accepts a trusted export and that UUID, checks equality against the live legacy draft during import and refuses an already initialized target. It returns sensitive SQL containing curriculum data. Only use it in a protected migration session. Do not upload the generated SQL to Git, Pages, logs or chat. The existing publication stays in place. Activation changes the reader to emit a calendar-only projection, even for the old publication. Private notes are removed immediately. Saving is separate from publishing.

After validation, a new publication updates the legacy published schedule and internal publication metadata. It excludes internal notes, preserves original event IDs across subsequent display renumbering and aborts if the legacy revision, publication or token has drifted. An explicit administrator rotation replaces both tokens atomically. The production subscription and the testing subscription are separate. Existing staging subscriptions never automatically switch to production.

## Remaining checks before cutover

1. Confirm the live draft still matches the approved export. Check role mapping, functions, triggers, grants, published IDs and publication state through authorized read-only inspection. Confirm calendar_feed reads the expected published JSON and ensure no previous renumbering requires an additional mapping. Verify backups and preserve the existing Edge source.
2. The generated initialization transaction includes activate.sql. It revokes old application roles' direct table access and legacy saves, restricts the feed to calendar fields, then enables the new membership-checked RPC. Confirm that no other client depends on direct access. The old app and v2 must not operate concurrently as editors.
3. Obtain explicit production approval. Use a maintenance window, capture fresh state and retain the original release. Validate the additive schema, exact draft import, administrator access and the preserved URL before switching the Pages build. Never merge the candidate folder directly as a deployment.
4. Keep all changes draft-only until publication is authorized. The bridge deliberately does not change a subscription on import or on save. Test updates against a separate fixture before a live publication.
5. For rollback, freeze writes and export newer v2 revisions. Disable the new RPC before restoring the prior Pages assets and the minimum legacy editor permissions from a verified backup. Retain feed redaction and keep anonymous writes disabled. The original draft stays intact. Reconcile changes before reopening editing. If publication occurred, recover the prior published snapshot from the protected backup as authorized. Never restore a revoked subscription token automatically. Leave v2 history preserved until verified recovery.

## Security review and test record · December 19, 2026

Read-only production inspection matched the export to legacy revision 7. The 343 visible event IDs, dates, titles and presenters agree between draft and publication. The legacy reader returns the published JSON with a valid token. The installed Edge formatter includes 81 event notes. The legacy writer checks auth.uid() and editor membership before writing, even though anonymous execution is granted. No production API write was attempted.

The prepared activation keeps the existing UUID and endpoint, projects only the start year and visible event ID, date, type, title and presenter, removes the legacy write grant, blocks anonymous Auth accounts, and restricts ordinary signed-in users to a membership-checked RPC. Access policies evaluate the user ID with a scalar subquery. The original tables and stored publication are retained. Privileged owners and service roles remain outside the ordinary browser role model. A subscription link is a bearer credential. It cannot erase previously cached events or notes. If a link is compromised, rotate it and redistribute only with approval.

Run release/browser-test.py with the same trusted export and NODE_PATH as release/test.cjs, plus Python Playwright and CHROME pointing to Chromium. It intercepts all traffic, substitutes a test identity and uses disposable PostgreSQL. The source used for the formatter test was kept outside the repository. No live keys, account IDs, subscription tokens or user exports are stored in test output.

Expected residual warnings include the purposefully callable calendar reader, restricted authenticated RPC, and disabled paid leaked-password screening. Confirm the role grants, current backups and provider-specific behavior before a separately authorized deployment. Do not use this rehearsal as proof of live cutover or as authorization to deploy.
