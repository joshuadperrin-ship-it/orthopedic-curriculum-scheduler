# GitHub Pages and Supabase integration

Open candidate/index.html using a static web server or run python package-stage.py /path/to/new-output to assemble the eight static files. The default saves in browser storage only. This branch leaves the root Pages website unchanged. No workflow publishes on push. The Node/SQLite server documented below remains an optional test harness. It is unnecessary for the Pages build.

## Shared staging

Use a separate Supabase project, a separate static origin, synthetic data and confirmed test users. Never provide service keys to the browser. The package builder and browser both reject the existing production project. The SQL itself cannot identify your intended project. Check the target before applying anything.

1. Apply supabase/staging.sql on the isolated project. The private schema holds a revision log, member roles and published snapshot. The only new public entry points are wsu_stage_request and wsu_stage_feed.
2. From the staging SQL editor, initialize one confirmed admin with the following statement using their actual Auth UUID. Check one row was inserted.

       insert into wsu_stage.members(uid,access)
       select id,'admin' from auth.users
       where id = 'REPLACE-WITH-TEST-UUID'::uuid and email_confirmed_at is not null;

3. Deploy only the wsu-calendar function from this directory to that test project. It uses the Supabase URL and anon key supplied in the function environment. The feed is intentionally readable by its secret URL and does not require a Google login. Protect that URL. Rotate it after any disclosure.
4. Run package-stage.py with WSU_STAGE_URL and WSU_STAGE_KEY in the environment. The URL is the project root, and the key must be publishable. Host the generated directory at a separate HTTPS staging origin. Do not change the production Pages source.
5. Sign in and check the seeded calendar. For an exported draft, Recovery accepts a trusted Release 3 schedule containing curriculum and events, a wrapped schedule backup or one exported scheduler_state row. Check counts and IDs before saving revision 1. Import does not copy account credentials, history or feed tokens.
6. Add other confirmed test accounts via Administration. Supabase Auth owns passwords. An expired session requires another sign-in. Export unsaved edits before reloading. Publish explicitly after saving. The feed serves the last published snapshot until the next publication.

## Validation scope

Run node tests.cjs and browser.py as described below. For the Supabase suite install @electric-sql/pglite@0.6.3 in a temporary npm prefix, set NODE_PATH to its node_modules and run CHROME=/path/to/chromium python pages-test.py with Playwright installed. The browser intercepts every network request. PGlite executes the migration and access checks with fixture users and simulated Auth/PostgREST transport. The feed handler runs locally. No real identity provider, Supabase gateway, hosted Edge runtime, Pages deployment or Google subscription was used.

Client checks cover scheduling. The database enforces role access, revision conflicts, snapshot shape, duplicate slots, complete morning date coverage, meeting pairs, weekly FRD limits, assigned identities, publication coverage and protected editor changes. It does not reproduce every scheduling rule. Only trusted administrators should publish. A production migration and rollback rehearsal require an independently verified database export and separate approval.

# Wright State Orthopaedics • Staging candidate

Based on joshuadperrin-ship-it/orthopedic-curriculum-scheduler at bac344dba72145ce724cdbf220c0e9a6dc76b43d. The candidate runs separately. It contains no production config, account, keys or live database. No live schedule was retrieved. Use only trusted curriculum exports and synthetic account data for staging.

## Open the calendar

For an offline trial open Wright-State-Staging.html in Chrome. Select a date card for presenter, protection, completion and move controls. Drag a teaching card onto another teaching date to swap. Select Find compatible dates for up to ten legal alternatives closest to your selected date. Open inventory below the calendar for block placement or an afternoon lab. Click a reserve to release it with a reason. Remove the assignment and reinstate the reserve to reverse that exception.

Save draft explicitly. The offline copy uses browser storage and keeps one prior save. Moving the file or clearing browser data may remove access to local drafts. Recovery downloads JSON or restores into the working draft. Download a copy before switching computers or rolling over. Offline mode has no shared roles or subscription endpoint.

## Run a shared staging server

Use Node 24 with node:sqlite. No runtime package installation is needed. From this directory run the following in Bash. Keep the server on loopback during validation.

```bash
umask 077
read -r -p 'First admin email: ' ADMIN_EMAIL
read -rs -p 'First admin password (14+ characters): ' ADMIN_PASSWORD
export ADMIN_EMAIL ADMIN_PASSWORD
node server.cjs
```

Open http://127.0.0.1:8787 and sign in in Administration. Save draft to initialize revision 1. Subsequent starts use node server.cjs without bootstrap credentials. Remove the bootstrap variables from your shell after stopping the first run. DB selects a database path. PORT selects the loopback port. ORIGIN must exactly match the browser origin when using a staging TLS reverse proxy. Keep database files and backups outside any web root. Do not expose this candidate directly to the internet.

The server uses a local SQLite database with an append-only revision history, session cookies and a separate published ICS snapshot. Stale saves fail. Export changes before reloading and reconcile manually. History restores into a draft. Save to append a new revision. For a full backup stop the process, copy the database with any WAL and SHM sidecars to secure storage, then verify by starting on a separate copy. JSON handoff omits accounts, history and subscription credentials.

## Annual handoff

1. Save the current draft and download JSON. Verify that the incoming chief can open a copy in staging.
2. In Administration → Users & chief handoff, add the incoming chief as admin with a unique password. Viewers can read drafts. Editors can save ordinary changes. Admins can reopen protected records, manage users, roll over and publish. A second administrator is needed to alter your own account.
3. Have the incoming chief verify their login and latest revision. They can disable or demote the outgoing chief. Rotate the feed if appropriate. Rotation invalidates all existing subscriptions.
4. The two-year cycle continues through its second July. For the next two-year cycle, enter the start year and actual OITE dates for both years in Administration. Build new cycle, review, then save. This clears presenter assignments, locks, completions, date exceptions and scheduled afternoon dates in the new draft. The curriculum and lab inventory carry forward.
5. Check lecture coverage, exam dates, meeting exceptions and presenters before publishing. The server publishes only the saved revision. Changes require republishing.

## Calendar integration

ICS is a one-time import. For ongoing one-way updates publish on an isolated HTTPS host, copy the private subscription URL and use Google Calendar's From URL option. Anyone with that URL can read the published schedule and presenter names. The current client excludes internal notes from subscriptions. Private ICS with notes is for staff only. Keep sensitive information out of notes. Client refresh is asynchronous. No OAuth, two-way editing or Google account access is included. Afternoon lab times remain unspecified and are omitted along with reserves, breaks and open dates. Morning starts are 6:45 Eastern with Wednesday endings at 7:45 and other endings at 7:30. US daylight saving rules are encoded.

## Import without touching production

Use a trusted, locally supplied Release 3 backup, a raw schedule, or a single exported scheduler_state row with a draft object. No network credentials are needed. The importer validates before writing and refuses existing destinations.

```bash
node migrate.cjs export.json
node migrate.cjs export.json new-staging.sqlite
DB=new-staging.sqlite node server.cjs
```

Set bootstrap credentials for that first server start. Import transfers the draft only. If curriculum is absent the Release 3 seed is used and the report flags usedSeed. The migration expects a complete compatible schedule. Compare the import report and backup with the original. Verify account mapping separately. Live Supabase migration, deployment and rollback rehearsal remain outstanding. This server requires persistent disk and cannot run on static GitHub Pages alone.

## Rules and limitations

The original template stays authoritative for 2027–29. Its 417 dates contain 218 morning assignments and 18 reserves. Earlier Phase24D3 differs in type or lecture ID on 199 dates. The two removed TR-PE conferences remain excluded. All 56 Phase24E1 blocks matched names and ordered IDs and all 167 conference inventory rows matched titles and formats. The other 67 records include supplemental sessions and labs. Five physical exam workshops are required per year for a complete cycle.

New cycles target 109 teaching slots per year. Eleven eligible Mondays each year are spaced across seven non-trauma clinical specialties for radiology. Other second and fourth Mondays remain available. Meetings skip pairs that fall in breaks except July 14 M&M. The cycle form defaults to 14 days per exam and asks you to widen the interval if six eligible slots are unavailable. Older generated schedules without window metadata retain their original 21-day calculation. Reserves favor the week after the exam, Thanksgiving and end of year. These choices need review against the actual exam and institutional calendar. No pediatrics or Friday teaching is generated.

Auto-schedule prioritizes the approved sequence, prerequisites, protected dates and a single FRD per week. It can move unprotected manual placements. Review changes before applying. With custom constraints or capacity changes the heuristic can reject a feasible schedule. Adjust dates, release a reserve or unschedule affected blocks and retry. There is no faculty availability model or chief roster quota solver. This is a staging build. Security review, live account testing and confirmation of deployment infrastructure are pending.

## Reproduce validation

Run node tests.cjs. With Python Playwright and Chromium installed, run CHROME=/path/to/chromium python browser.py. Browser tests create a disposable database and require the standalone HTML two directories above this folder. Run python build.py first to rebuild from the unchanged ../preview.html. The build writes index.html, identity.cjs and ../../Wright-State-Staging.html. Test credentials are disposable fixtures. Never reuse them.


## Annual planning

Use Calendar → Annual planning. Select one academic year at a time. The workshop summary lists the five sessions. Enter four or five chief names, one per line, for the ten grand rounds in that year. Preview includes standalone and embedded presentations. Existing names remain assigned unless you select reassignment. Locked or completed sessions always keep their original presenters. A roster mismatch must be resolved before applying. Saving or publishing presenter names does not grant sign-in access.

The OITE date is optional until you request an OITE preview. The existing-cycle preview starts at 14 days and never silently widens the window. It first retains reviews that already fit, then tries to exchange outlying reviews with eligible dates. If a proposal would break teaching order or other rules, a bounded search tries alternatives. You may need to widen the window. Review the changes, apply to draft, then save. Rebuilding a new cycle clears both rosters and per-year overrides. Saving does not change subscribers' calendars until an administrator republishes.

## Draft review and migration rehearsal

Calendar → Agenda view shows scheduled events for the selected month, including afternoon labs with time pending. Month view restores the grid. Review changes compares the current draft against the last saved or initially loaded copy, using permanent identifiers for curriculum entries. Recovery shows a comparison before replacing the working draft. A restored schedule needs a separate save. Publishing remains a distinct action.

For migration rehearsal use Node 24 and @electric-sql/pglite 0.6.3 as in the handoff test. Run node rehearse.cjs for the repository fixture or node rehearse.cjs /secure/path/backup.json with an authorized export containing both events and curriculum. Run node readiness.cjs /secure/path/backup.json --strict separately for policy warnings.

The rehearsal loads a synthetic legacy schema in memory, checks transaction rollback, applies the additive staging migration, imports and compares the complete normalized draft, simulates a subscription and checks the original row and marker function. Nothing connects to a live database. It cannot verify production Auth, existing RPC definitions, provider configuration, real user permissions, or continuity of subscription URLs. Keep real exports outside source control.

## Teaching text preservation

The HTML build isolates the structured teaching data before modifying any interface text. The regression suite compares every embedded teaching field with the original Release 3 preview. The staging correction on December 16 preserves revision 1 and the subscription. Revision 2 restores the original wording of eight topic and literature fields across TR-20, TR-28, AR-24, SM-16, H-09 and FA-12. The zero UUID is reserved for this maintenance entry. The historical author display may label it as a former member.
