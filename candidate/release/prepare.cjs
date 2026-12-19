// Offline build only. No network, deployment hooks, database connection or credentials.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {inspect}=require('../readiness.cjs');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const url='https://puyoxeussrrjccklmqjm.supabase.co';
function once(s,from,to){
  assert.equal(s.split(from).length,2,'Expected exactly one source marker: '+from);
  return s.replace(from,()=>to);
}
function build(){
 const cfg=read('../config.js');
 const key=cfg.match(/key:'(sb_publishable_[\w-]+)'/)?.[1];
 assert(key&&cfg.includes("url:'"+url+"'"),'Production project mismatch');
 const pages=read('pages.js');
 const api=pages.slice(pages.indexOf('async function supabaseRequest('))
  .replaceAll('wsu_stage_request','wsu_v2_request')
  .replace('/functions/v1/wsu-calendar?','/functions/v1/calendar?')
  .replace('Sign in to staging','Sign in to the scheduler');
 const web={
 'index.html':once(once(read('index.html'),'Wright State Orthopaedics | Staging','Wright State Orthopaedics | Curriculum'),'staging-config.js','scheduler-config.js'),
 'scheduler-config.js':'window.WSU_RELEASE='+JSON.stringify({url,key})+';\n',
 'pages.js':`const stage=window.WSU_RELEASE,sandbox=false,remote=true,authKey="wsu-v2:"+stage?.url;
function stageCheck(){
 if(stage?.url!==${JSON.stringify(url)}||!stage.key?.startsWith('sb_publishable_'))throw Error('Incorrect scheduler configuration');
}
`+api,
 'app.js':read('app.js').replace(' · staging',' · shared schedule').replace('staging revision','revision')
 .replace('Use your staging email and password below. Opening the private site with ChatGPT is a separate step.','Sign in with your existing scheduler account.')
 .replace('Staging unavailable','Scheduler unavailable').replace('the staging server','a server'),
 };
 for(const f of ['app.css','seed.js','engine.js','rules.js'])web[f]=read(f);
 assert(!Object.values(web).join('').includes('iehxwpuibbtsvalyjkne'));
 assert.equal(web['index.html'].split('const phase2Fields=')[1].split('\n')[0],read('../preview.html').split('const phase2Fields=')[1].split('\n')[0]);
 let sql=read('supabase/staging.sql').split('create or replace function public.wsu_stage_feed')[0];
 sql=sql.slice(sql.indexOf('begin;')).replaceAll('wsu_stage','wsu_v2').replace('No staging access','No scheduler access');
 sql=once(sql,'create schema if not exists wsu_v2;',`create schema wsu_v2;
do $$ begin
 if to_regprocedure('public.wsu_v2_request(text,jsonb)') is not null then raise exception 'RPC already exists';end if;
 if (select count(*) from public.scheduler_state where id=1 and draft is not null and feed_token is not null)<>1 then raise exception 'Missing legacy state';end if;
end $$;`);
 sql=once(sql,'create or replace function public.wsu_v2_request',read('release/bridge.sql')+'\ncreate function public.wsu_v2_request');
 sql=once(sql,'  update wsu_v2.head set published=h.rev,ics=payload->>\'ics\' where singleton = true;',`  perform wsu_v2.sync_feed(prev,h.token,false);
  update wsu_v2.head set published=h.rev where singleton=true;`);
 sql=once(sql,'  update wsu_v2.head set token=gen_random_uuid()::text where singleton = true;', '  perform wsu_v2.sync_feed(null,h.token,true);');
 sql=once(sql,'grant execute on function public.wsu_v2_request(text,jsonb) to authenticated;', 'revoke all on function public.wsu_v2_request(text,jsonb) from authenticated;');
 sql=once(sql,"if actor is null then","if actor is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then");
 sql=once(sql,"perform wsu_v2.check_schedule(prev,true);",`perform wsu_v2.check_schedule(prev,true);
  if exists(select 1 from (values(1),(2)) as years(y) where
    (select count(*) from jsonb_array_elements(prev->'events') e
     where (e->>'year')::int=y and e->>'kind'='General education' and e->>'format'='PE')<>5)
    then raise exception 'Five workshops required in each academic year';end if;`);
 return {web,sql:sql+'\ncommit;\n'};
}
function initialize(raw,admin){
 assert.match(admin,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
 assert(raw.curriculum&&raw.events,'Complete scheduler export required');
 const {state,report}=inspect(raw);assert.deepEqual(report.errors,[]);
 // Dollar-quote trusted JSON and reject any delimiter collision.
 function literal(value){const v=JSON.stringify(value);assert(!v.includes('$snapshot$')&&!v.includes('$load$'));return '$snapshot$'+v+'$snapshot$::jsonb'}
 return `begin;
do $load$
declare legacy public.scheduler_state%rowtype; incoming jsonb:=${literal({...state,revision:1})};
begin
 select * into strict legacy from public.scheduler_state where id=1 for update;
 if not exists(select 1 from wsu_v2.legacy_guard g join wsu_v2.head h using(singleton)
    where g.revision=legacy.revision and h.token=legacy.feed_token::text
    and g.published_digest=md5(coalesce(legacy.published::text,'null')))
   then raise exception 'Legacy state changed since preparation';end if;
 if legacy.draft is distinct from ${literal(raw)} then raise exception 'Legacy draft changed'; end if;
 if not exists(select 1 from public.scheduler_members m join auth.users u on u.id=m.user_id
 where m.user_id='${admin}' and m.role='editor' and u.email_confirmed_at is not null) then raise exception 'Confirmed editor required';end if;
 perform wsu_v2.check_schedule(incoming,true);
 insert into wsu_v2.members(uid,access) select user_id,case when user_id='${admin}' then 'admin' else role end from public.scheduler_members;
 insert into wsu_v2.history(rev,author,draft) values(1,'${admin}',incoming);
 insert into wsu_v2.calendar_ids(cycle,identity_key,original_id)
 select (incoming->>'start')::int,coalesce(e->>'conferenceInternalId','recurring:'||(e->>'id')),e->>'id'
 from jsonb_array_elements(incoming->'events') e where e->>'kind' not in ('No conference','Open','Reserve','Afternoon');
 update wsu_v2.head set rev=1 where singleton and rev=0;
 if not found then raise exception 'Not an empty target'; end if;
end $load$;
${read('release/activate.sql')}
commit;`;
}
module.exports={build,initialize};
if(require.main===module){
 const dest=path.resolve(process.argv[2]);const {web,sql}=build();
 fs.mkdirSync(dest,{mode:0o700});fs.mkdirSync(path.join(dest,'pages'));
 for(const [name,bytes] of Object.entries(web))fs.writeFileSync(path.join(dest,'pages',name),bytes);
 fs.writeFileSync(path.join(dest,'schema.sql'),sql);
 console.log('Offline candidate built. No database or hosting changes.');
}
