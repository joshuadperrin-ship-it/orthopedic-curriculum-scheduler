// Rehearse a trusted export in a new, in-memory PostgreSQL instance only.
const { PGlite }=require('@electric-sql/pglite');
const assert=require('node:assert/strict'),fs=require('node:fs');
const {inspect,seed}=require('./readiness.cjs');
const {makeICS,draftDiff}=require('./shared.cjs');
async function main(){
  const file=process.argv[2];
  const input=file?JSON.parse(fs.readFileSync(file,'utf8')):seed();
  const raw=Array.isArray(input)?input[0]:input;
  const schedule=raw.schedule||raw.draft||raw;
  if(file&&!schedule.curriculum)throw Error("Incomplete export. Include curriculum before rehearsing.");
  const {state,report}=inspect(input);
  assert.deepEqual(report.errors,[]);
  const db=new PGlite();
  try {
    const uid='00000000-0000-4000-8000-000000000001';
    await db.exec(`create role anon;create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql as $$select '${uid}'::uuid$$;
      insert into auth.users values('${uid}','admin@example.invalid',now());
      create table public.scheduler_state(revision integer,draft jsonb);
      create function public.save_schedule() returns integer language sql as $$select 77$$;`);
    await db.query('insert into public.scheduler_state values(77,$1::jsonb)',[JSON.stringify(schedule)]);
    const legacy=async()=>{
      const row=(await db.query("select draft,revision,public.save_schedule() as marker from public.scheduler_state")).rows;
      assert.deepEqual(row,[{draft:schedule,revision:77,marker:77}]);
    };
    const sql=fs.readFileSync(__dirname+'/supabase/staging.sql','utf8');
    const body=sql.replace(/^begin;$/m,'').replace(/^commit;$/m,'');
    await db.exec('begin;'+body+'rollback;');
    assert.equal((await db.query("select to_regnamespace('wsu_stage') as n")).rows[0].n,null);
    await legacy();
    console.log("PASS rollback before commit and unchanged legacy state");
    await db.exec(sql);
    await db.query("insert into wsu_stage.members values($1,'admin')",[uid]);
    await db.exec("set role authenticated");
    const rpc=async(op,payload={})=>(await db.query("select public.wsu_stage_request($1,$2::jsonb) as result",[op,JSON.stringify(payload)])).rows[0].result;
    assert.equal((await rpc('save',{state,rev:0})).rev,1);
    const readback=(await rpc('state')).state;
    assert.deepEqual(draftDiff(state,readback),[]);
    assert.deepEqual({...state,revision:1},readback);
    console.log("PASS all migrated fields and "+report.dates+" dates round-tripped");
    const feed=makeICS(readback,1);
    assert.equal((await rpc('publish',{rev:1,ics:feed})).rev,1);
    const secret=(await rpc('feed')).key;
    await db.exec("set role anon");
    assert.equal((await db.query("select public.wsu_stage_feed($1) as ics",[secret])).rows[0].ics,feed);
    await db.exec('reset role');
    await legacy();
    console.log("PASS "+report.feedCount+" events in disposable subscription and legacy readback");
    console.log(file?"Source: local export":"Source: repository fixture", "•",report.review.length,"readiness warnings");
  }finally{await db.close()}
}
main().catch(e=>{console.error("Migration rehearsal failed",e.code||e.name);process.exitCode=1});
