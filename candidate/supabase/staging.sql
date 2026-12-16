-- Run only on a separate Supabase test project. This migration does not
-- touch scheduler_state, save_schedule or the existing calendar function.
begin;
create schema if not exists wsu_stage;
revoke all on schema wsu_stage from public, anon, authenticated;
create table if not exists wsu_stage.members(
 uid uuid primary key references auth.users(id) on delete cascade,
 access text not null check(access in ('admin','editor','viewer','disabled')));
create table if not exists wsu_stage.history(
 rev integer primary key, author uuid not null, at timestamptz not null default now(), draft jsonb not null);
create table if not exists wsu_stage.head(
 singleton boolean primary key default true check(singleton),
 rev integer not null default 0, published integer references wsu_stage.history(rev),
 token text not null default gen_random_uuid()::text, ics text);
insert into wsu_stage.head(singleton) values(true) on conflict do nothing;
alter table wsu_stage.history enable row level security;
alter table wsu_stage.members enable row level security;
alter table wsu_stage.head enable row level security;
revoke all on all tables in schema wsu_stage from public, anon, authenticated;

-- Check server-side invariants even if the browser is out of date.
create or replace function wsu_stage.check_schedule(s jsonb, publishing boolean)
returns void language plpgsql set search_path='' as $$
declare
 first_day date:=make_date((s->>'start')::int,7,1);
 last_day date:=make_date((s->>'start')::int+2,7,1);
begin
 if exists (
  with slots as (
   select (e->>'date')::date d,e->>'date' raw,e->>'kind' kind,e->>'id' id,
    (e->>'year')::int yr,e->>'format' fmt
   from jsonb_array_elements(s->'events') e
  )
  select 1 from slots a where
   d is null or raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   or d<first_day or d>=last_day or extract(isodow from d)>4
   or yr is distinct from (case when d<first_day+interval '1 year' then 1 else 2 end)
   or id is null or id !~ '^[a-zA-Z0-9_-]+$'
   or kind is null or kind not in ('General education','Afternoon','Open','Reserve','No conference',
    'M&M','Resident meeting','Fracture conference','Specialty radiology','Research meeting','Department meeting')
   or (kind='M&M' and not exists(select 1 from slots b where b.d=a.d+1 and b.kind='Resident meeting'))
   or (kind='Resident meeting' and (extract(isodow from d)<>4 or extract(day from d) not between 15 and 21
    or not exists(select 1 from slots b where b.d=a.d-1 and b.kind='M&M')))
   or (kind='Department meeting' and (extract(isodow from d)<>3 or extract(day from d)<29))
   or (kind='Specialty radiology' and (extract(isodow from d)<>1 or ((extract(day from d)::int-1)/7)%2<>1))
   or (kind='Fracture conference' and (extract(isodow from d)<>1 or ((extract(day from d)::int-1)/7)%2<>0))
 ) then raise exception 'Invalid calendar date, recurrence or meeting pair'; end if;
 if (select count(*) from jsonb_array_elements(s->'events') e where e->>'kind'<>'Afternoon')
    <> (select count(*) from generate_series(0,last_day-first_day-1) i where extract(isodow from first_day+i)<=4)
 then raise exception 'Missing morning date'; end if;
 if exists(select 1 from jsonb_array_elements(s->'events') e where e->>'format'='FRD'
   group by date_trunc('week',(e->>'date')::timestamp) having count(*)>1)
 then raise exception 'Multiple FRD sessions in one week'; end if;
 if exists (
  with records as (
   select x->>'id' id,x->>'internalId' identity_key from jsonb_array_elements(
     (s#>'{curriculum,lectures}') || (s#>'{curriculum,blocks}')) x
  )
  select 1 from records group by id having id is null or count(*)>1
  union all select 1 from records group by identity_key having identity_key is null or count(*)>1
 ) then raise exception 'Missing or duplicate curriculum identity'; end if;
 if exists(
  with lectures as (
   select l->>'id' id,l->>'internalId' ref,l->>'format' fmt,l->>'category' category,(l->>'year')::int yr
    from jsonb_array_elements(s#>'{curriculum,lectures}') l
  ), assigned as (
   select e->>'id' id,e->>'conferenceInternalId' ref,e->>'format' fmt,e->>'kind' kind,(e->>'year')::int yr
    from jsonb_array_elements(s->'events') e where e->>'kind' in ('General education','Afternoon')
  )
  select 1 from lectures l full join assigned a using(id)
  where l.id is null or (a.id is null and publishing and l.category is distinct from 'Afternoon')
   or (a.id is not null and (l.ref is distinct from a.ref or l.fmt is distinct from a.fmt
    or (l.category='Afternoon') is distinct from (a.kind='Afternoon') or (l.yr<>0 and l.yr<>a.yr)))
 ) then raise exception 'Missing or inconsistent conference assignment'; end if;
end $$;
revoke all on function wsu_stage.check_schedule(jsonb,boolean) from public,anon,authenticated;

create or replace function public.wsu_stage_request(op text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); privilege text; email text; h wsu_stage.head%rowtype;
 prev jsonb; incoming jsonb:=payload->'state'; target uuid; result jsonb;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if op in ('save','publish','rotate','member') then
  select * into strict h from wsu_stage.head for update;
 else select * into strict h from wsu_stage.head;
 end if;
 select m.access,u.email into privilege,email from wsu_stage.members m join auth.users u on u.id=m.uid where m.uid=actor;
 if privilege is null or privilege='disabled' then raise exception 'No staging access'; end if;
 select draft into prev from wsu_stage.history where rev=h.rev;
 if op='state' then return jsonb_build_object('name',email,'role',privilege,'rev',h.rev,'state',prev); end if;
 if privilege='viewer' then raise exception 'Read only'; end if;
 if op='history' then
  select jsonb_agg(jsonb_build_object('rev',rev,'name',coalesce(u.email,'Former member'),'at',at) order by rev desc)
  into result from wsu_stage.history r left join auth.users u on u.id=r.author;
  return coalesce(result,'[]'::jsonb);
 elsif op='restore' then
  select draft into strict result from wsu_stage.history where rev=(payload->>'rev')::integer;
  return result;
 end if;
 if op in ('save','publish') and (payload->>'rev')::integer is distinct from h.rev then
  raise exception 'Newer revision exists. Export your edits before reloading.';
 end if;
 if op='save' then
  if not coalesce(jsonb_typeof(incoming->'events')='array' and jsonb_array_length(incoming->'events')>0
   and jsonb_array_length(incoming#>'{curriculum,lectures}')>0
   and jsonb_array_length(incoming#>'{curriculum,blocks}')>0
   and (incoming->>'start')::integer between 2020 and 2090,false)
   or octet_length(incoming::text)>12000000 then raise exception 'Invalid schedule'; end if;
  if exists(select 1 from jsonb_array_elements(incoming->'events') e
    group by e->>'date', (e->>'kind'='Afternoon') having count(*)>1)
    or exists(select 1 from jsonb_array_elements(incoming->'events') e group by e->>'id' having count(*)>1)
    then raise exception 'Duplicate date or ID'; end if;
  perform wsu_stage.check_schedule(incoming,false);
  if privilege<>'admin' then
   if prev is null or prev->'start' is distinct from incoming->'start'
    or prev->'exams' is distinct from incoming->'exams'
    or exists(select 1 from jsonb_array_elements(prev->'events') e
     where (e->>'locked'='true' or e->>'status'='Completed')
       and not ((incoming->'events') @> jsonb_build_array(e)))
    then raise exception 'Admin required for initialization, rollover or protected changes'; end if;
  end if;
  h.rev:=h.rev+1;
  insert into wsu_stage.history(rev,author,draft) values(h.rev,actor,jsonb_set(incoming,'{revision}',to_jsonb(h.rev)));
  update wsu_stage.head set rev=h.rev where singleton = true;
  return jsonb_build_object('rev',h.rev);
 end if;
 if privilege<>'admin' then raise exception 'Admin required'; end if;
 if op='publish' then
  if prev is null or not coalesce((payload->>'ics') like 'BEGIN:VCALENDAR%END:VCALENDAR%' and length(payload->>'ics')<3000000,false) then raise exception 'Invalid publication'; end if;
  perform wsu_stage.check_schedule(prev,true);
  if regexp_count(payload->>'ics','BEGIN:VEVENT')<>(select count(*) from jsonb_array_elements(prev->'events') e
   where e->>'kind' not in ('No conference','Reserve','Open','Afternoon')) then raise exception 'Feed count mismatch'; end if;
  update wsu_stage.head set published=h.rev,ics=payload->>'ics' where singleton = true;
  return jsonb_build_object('rev',h.rev);
 elsif op='feed' then return jsonb_build_object('key',h.token);
 elsif op='rotate' then
  update wsu_stage.head set token=gen_random_uuid()::text where singleton = true;
  return '{}'::jsonb;
 elsif op='member' then
  select id into strict target from auth.users where lower(auth.users.email)=lower(trim(payload->>'email')) and email_confirmed_at is not null;
  if target=actor then raise exception 'A second admin must change your access'; end if;
  insert into wsu_stage.members(uid,access) values(target,payload->>'role')
   on conflict(uid) do update set access=excluded.access;
  return '{}'::jsonb;
 elsif op='users' then
  select jsonb_agg(jsonb_build_object('name',u.email,'role',m.access) order by u.email) into result
  from wsu_stage.members m join auth.users u on m.uid=u.id;
  return result;
 end if;
 raise exception 'Unknown operation';
end $$;
revoke all on function public.wsu_stage_request(text,jsonb) from public,anon;
grant execute on function public.wsu_stage_request(text,jsonb) to authenticated;

create or replace function public.wsu_stage_feed(secret text) returns text
language sql security definer stable set search_path='' as $$
 select ics from wsu_stage.head where token=secret and published is not null;
$$;
revoke all on function public.wsu_stage_feed(text) from public;
grant execute on function public.wsu_stage_feed(text) to anon,authenticated;
commit;
