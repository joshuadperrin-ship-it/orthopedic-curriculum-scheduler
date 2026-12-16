// Only used by pages-test.py. PostgreSQL is real, Auth identities are fixtures.
const { PGlite } = require("@electric-sql/pglite"),
  fs = require("fs"),
  assert = require("node:assert/strict");
async function main() {
  const db = new PGlite();
  const { calendar } =
    await import("./supabase/functions/wsu-calendar/handler.js");
  await db.exec(`create role authenticated;create role anon;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now());
 create function auth.uid() returns uuid language sql as $$select current_setting('test.actor',true)::uuid$$;
 create table public.scheduler_state(revision int); insert into public.scheduler_state values(123);`);
  const migration = fs.readFileSync("supabase/staging.sql", "utf8");
  // Hosted REST rejects unqualified updates, even on a one-row table.
  const writes = migration.match(/update\s+wsu_stage\.head\s+set[^;]+;/gi) || [];
  assert.equal(writes.length, 3);
  for (const write of writes) assert.match(write, /where\s+singleton\s*=\s*true\s*;/i);
  await db.exec(migration);
  await db.exec(migration);
  for (let i = 1; i <= 4; i++) {
    await db.query("insert into auth.users(id,email) values ($1,$2)", [
      user(i),
      "u" + i + "@example.test",
    ]);
    if (i < 4)
      await db.query("insert into wsu_stage.members values ($1,$2)", [
        user(i),
        ["", "admin", "editor", "viewer"][i],
      ]);
  }
  function user(i) {
    return "00000000-0000-0000-0000-00000000000" + i;
  }
  await db.exec("set role anon");
  await assert.rejects(
    db.query("select public.wsu_stage_request('state')"),
    /permission denied/,
  );
  await db.exec("set role authenticated");
  await assert.rejects(
    db.query("select * from wsu_stage.history"),
    /permission denied/,
  );
  console.log("ready");
  for await (let line of require("readline").createInterface({
    input: process.stdin,
  })) {
    try {
      const { id, op, payload, url } = JSON.parse(line);
      if (url) {
        await db.exec("set role anon");
        let r = await calendar(
          new Request(url),
          "https://example.test",
          "test",
          async (_, init) => {
            const { secret } = JSON.parse(init.body);
            let q = await db.query(
              "select public.wsu_stage_feed($1) as value",
              [secret],
            );
            return Response.json(q.rows[0].value);
          },
        );
        console.log(JSON.stringify({ status: r.status, ics: await r.text() }));
        continue;
      }
      await db.exec("reset role");
      assert.equal(
        (await db.query("select revision from public.scheduler_state")).rows[0]
          .revision,
        123,
      );
      await db.exec("set role authenticated");
      await db.query("select set_config('test.actor',$1,false)", [user(id)]);
      let q = await db.query(
        "select public.wsu_stage_request($1,$2::jsonb) as value",
        [op, JSON.stringify(payload || {})],
      );
      console.log(JSON.stringify(q.rows[0].value));
    } catch (e) {
      console.log(JSON.stringify({ message: e.message }));
    }
  }
  await db.close();
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
