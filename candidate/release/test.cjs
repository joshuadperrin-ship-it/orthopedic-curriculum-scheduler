const {PGlite}=require('@electric-sql/pglite');
const {build,initialize}=require('./prepare.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {makeICS,apply,SEED}=require('../shared.cjs');
async function main(){
 const {web,sql}=build();
 for(const [name,body] of Object.entries(web))if(name.endsWith('.js'))new vm.Script(body,{filename:name});
 const files=[...web['index.html'].matchAll(/(?:src|href)="([\w.-]+\.(?:css|js))"/g)];
 assert(files.length>=7);for(const [,f] of files)assert(web[f]);
 assert(web['pages.js'].includes('/functions/v1/calendar?token='));
 assert(!web['pages.js'].includes('wsu_stage'));
 const raw=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],'utf8')):{start:2027,events:SEED.template,curriculum:{lectures:SEED.lectures,blocks:SEED.blocks,archive:[]}};
 const admin='00000000-0000-4000-8000-000000000001',viewer=admin.slice(0,-1)+'2';
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb$$;
 create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
 insert into auth.users values('${admin}','a@example.invalid',now()),('${viewer}','b@example.invalid',now());
 create table public.scheduler_members(user_id uuid primary key,role text check(role in ('viewer','editor')));
 insert into public.scheduler_members values('${admin}','editor'),('${viewer}','viewer');
 create table public.scheduler_state(id int primary key check(id=1),revision int not null,draft jsonb,published jsonb,feed_token uuid not null);
 alter table public.scheduler_members enable row level security;
 alter table public.scheduler_state enable row level security;
 create policy own_membership on public.scheduler_members for select to authenticated using(user_id=auth.uid());
 create policy read_state on public.scheduler_state for select to authenticated using(exists(select 1 from public.scheduler_members where user_id=auth.uid()));
 grant select on public.scheduler_members,public.scheduler_state to authenticated;
 create function public.save_schedule(integer,jsonb,boolean) returns integer language sql as $$select 77$$;
 create function public.calendar_feed(token uuid) returns jsonb language sql security definer as $$select published from public.scheduler_state where feed_token=token$$;`);
 await db.query('insert into public.scheduler_state values(1,77,$1,$2,gen_random_uuid())',[JSON.stringify(raw),JSON.stringify({start:raw.start,events:raw.events})]);
 const old=async()=> (await db.query('select * from public.scheduler_state')).rows[0];
 const original=await old();
 const body=sql.replace(/^begin;$/m,'').replace(/^commit;$/m,'');
 await db.exec('begin;'+body+'rollback;');assert.deepEqual(await old(),original);
 await db.exec(sql);
 for(const input of [initialize(raw,viewer),initialize({...raw,extra:true},admin)]){
   await assert.rejects(db.exec(input),/Confirmed editor|Legacy draft changed/);
   await db.exec('rollback');assert.deepEqual(await old(),original);
 }
 await db.exec("set role authenticated");
 await assert.rejects(db.query("select public.wsu_v2_request('state')"),/permission denied/);
 await db.exec("reset role");
 const activation=initialize(raw,admin);
 await db.exec(activation.replace(/commit;$/,"rollback;"));
 assert.deepEqual(await old(),original);
 assert.equal((await db.query("select has_function_privilege('authenticated','public.save_schedule(integer,jsonb,boolean)','EXECUTE') as old")).rows[0].old,true);
 await db.exec(activation);assert.deepEqual(await old(),original);
 console.log('PASS package, rollback, wrong administrator, stale import and untouched legacy row');
 const rpc=async(op,payload={})=>(await db.query('select public.wsu_v2_request($1,$2::jsonb) response',[op,JSON.stringify(payload)])).rows[0].response;
 const actor=async id=>db.query("select set_config('test.actor',$1,false)",[id]);
 const feed=async token=>(await db.query('select public.calendar_feed($1) f',[token])).rows[0].f;
 const baseline=await feed(original.feed_token);
 assert.equal(baseline.events.length,343);assert(!baseline.curriculum);
 assert(baseline.events.every(e=>Object.keys(e).sort().join()==='date,id,kind,presenter,title'));
 for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   await assert.rejects(db.query('select public.save_schedule(77,null,false)'),/permission denied/);
   for(const table of ['public.scheduler_state','public.scheduler_members','wsu_v2.history','wsu_v2.members'])
     await assert.rejects(db.query('select * from '+table),/permission denied/);
   assert.equal(await feed(null),null);
   assert.equal(await feed('00000000-0000-0000-0000-000000000000'),null);
   assert.deepEqual(await feed(original.feed_token),baseline);
   if(role==='anon')await assert.rejects(rpc('state'),/permission denied/);
   await db.exec('reset role');
 }
 await db.exec('set role authenticated');
 await actor('00000000-0000-4000-8000-000000000003');
 await assert.rejects(rpc('state'),/No scheduler access/);
 await actor(admin);
 await db.query("select set_config('test.jwt',$1,false)",[JSON.stringify({is_anonymous:true})]);
 await assert.rejects(rpc('state'),/Sign in required/);
 await db.query("select set_config('test.jwt','{}',false)");
 console.log("PASS restricted grants, anonymous and nonmember denial, token checks and original publication redaction");
 await actor(viewer);
 assert.equal((await rpc('state')).role,'viewer');
 await assert.rejects(rpc('save',{}),/Read only/);
 await actor(admin);
 const {role,state}=await rpc('state');assert.equal(role,'admin');
 const token=(await rpc('feed')).key;assert.equal(token,original.feed_token);
 if(process.env.RELEASE_BROWSER_FIXTURE==='1'){
   console.log("ready");
   for await(const line of require('node:readline').createInterface({input:process.stdin})){
     const {op,payload}=JSON.parse(line);
     try{console.log(JSON.stringify(await rpc(op,payload)))}
     catch(err){console.log(JSON.stringify({message:err.message}))}
   }
   return;
 }
 const changed=apply(structuredClone(state),{type:'move',id:'PD-05',date:'2027-08-04',swap:true});
 const renamed=changed.curriculum.lectures.find(e=>e.id==='PD-05');renamed.id='PD-105';
 const e=changed.events.find(e=>e.id==='PD-05');e.id=renamed.id;e.note='private note';e.presenter='Example';
 const save=await rpc('save',{rev:1,state:changed});assert.equal(save.rev,2);
 assert.deepEqual(await feed(token),baseline);
 const pub={rev:2,ics:makeICS(changed,2)};
 await rpc('publish',pub);
 const next=await feed(token);
 if(process.argv[3])await require("./edge-check.cjs")(process.argv[3],feed,token,original.published,next);
 const ids=a=>a.events.filter(e=>!['Open','No conference','Reserve','Afternoon'].includes(e.kind)).map(e=>a.start+'-'+e.id+'@ortho-curriculum').sort();
 assert.deepEqual(ids(next),ids(original.published));assert.equal(next.events.length,343);
 const moved=next.events.find(e=>e.id==='PD-05');
 assert.equal(moved.date,'2027-08-04');assert.equal(moved.presenter,'Example');
 assert(!JSON.stringify(next).includes('private note'));assert(!next.curriculum);
 assert(next.events.every(e=>!('note' in e)));
 console.log('PASS same URL and 343 existing event IDs after date and display-ID changes, draft isolation and privacy');
 await rpc('rotate');assert.equal(await feed(token),null);
 const newToken=(await rpc('feed')).key;assert.deepEqual(await feed(newToken),next);
 await db.exec('reset role');assert.deepEqual((await old()).draft,raw);
 await db.exec('update public.scheduler_state set revision=78 where id=1');
 await assert.rejects(rpc('publish',pub),/Legacy schedule changed/);
 assert.deepEqual(await feed(newToken),next);
 console.log('PASS explicit link rotation, original draft retention and conflict detection');
 }finally{await db.close()}
}
main().catch(e=>{console.error(e.code||e.name,String(e.message).slice(0,155),e.where?.slice(0,220),e.stack?.split('\n').find(x=>x.includes('test.cjs')));process.exitCode=1});
