# Release candidate · offline preparation only

Nothing in this directory deploys a website or contacts Supabase. Keep the source branch separate from main. No production writes, account changes, calendar publication or paid resources are authorized by this rehearsal.

## Build and test

From candidate, use Node 24. Run node release/prepare.cjs with a new directory outside the checkout. The pages subdirectory contains only static assets, pinned to the project identified in the existing public config. The generated schema.sql is separate from web assets. Never serve or commit private migration data.

Run node release/test.cjs with a local, trusted curriculum.json path. NODE_PATH must contain @electric-sql/pglite 0.6.3. An optional second path supplies reviewed calendar/index.ts source to test the formatter locally with dummy environment variables and an in-memory transport. Do not run unreviewed code. The embedded database models the observed table columns and roles. It does not reproduce all live grants, triggers or the body of calendar_feed.

## Compatibility boundary

The release keeps the existing calendar Edge function, calendar_feed RPC and production feed token. A separate wsu_v2 schema and wsu_v2_request RPC own drafts, revision history and membership. The staging build still rejects the production project. The builder changes only specific interface/configuration markers and verifies that structured teaching data remains unchanged.

The first import must specify a confirmed existing editor as administrator. The initialize helper accepts a trusted export and that UUID, checks equality against the live legacy draft during import and refuses an already initialized target. It returns sensitive SQL containing curriculum data. Only use it in a protected migration session. Do not upload the generated SQL to Git, Pages, logs or chat. The existing publication remains in place. Saving is separate from publishing.

The new publish transaction updates only the legacy published schedule after validation. It excludes internal notes, preserves original event IDs across subsequent display renumbering and aborts if the legacy revision, publication or token has drifted. An explicit administrator rotation replaces both tokens atomically. The production subscription and the testing subscription are separate. Existing staging subscriptions never automatically switch to production.

## Remaining checks before cutover

1. Confirm the live draft still matches the approved export. Check role mapping, functions, triggers, grants, published IDs and publication state through authorized read-only inspection. Confirm calendar_feed reads the expected published JSON and ensure no previous renumbering requires an additional mapping. Verify backups and preserve the existing Edge source.
2. Review existing database access. Plan to retire legacy writes and reconcile legacy read access before opening v2 to users. Removing a v2 member does not revoke separate legacy access. The old app and v2 must not operate concurrently as editors.
3. Obtain explicit production approval. Use a maintenance window, capture fresh state and retain the original release. Validate the additive schema, exact draft import, administrator access and the preserved URL before switching the Pages build. Never merge the candidate folder directly as a deployment.
4. Keep all changes draft-only until publication is authorized. The bridge deliberately does not change a subscription on import or on save. Test updates against a separate fixture before a live publication.
5. For rollback, freeze writes, export newer v2 revisions and restore the prior Pages assets and access rules. The original draft stays intact. Reconcile changes before reopening editing. If publication occurred, recover the prior published snapshot from the protected backup as authorized. Never restore a revoked subscription token automatically. Leave v2 history preserved until verified recovery.
