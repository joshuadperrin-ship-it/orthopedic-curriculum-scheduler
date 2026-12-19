-- Only used by the offline production builder. Do not run as a standalone script.
-- The existing reader, its URL and its UUID are retained. No token is exported.
create table wsu_v2.legacy_guard(
 singleton boolean primary key check(singleton), revision integer not null,
 published_digest text not null);
alter table wsu_v2.legacy_guard enable row level security;
revoke all on wsu_v2.legacy_guard from anon,authenticated,public;
insert into wsu_v2.legacy_guard
 select true,revision,md5(coalesce(published::text,'null')) from public.scheduler_state where id=1;
update wsu_v2.head set token=(select feed_token::text from public.scheduler_state where id=1)
 where singleton=true;

-- Keep the original ID used by the calendar endpoint, even after display renumbering.
create table wsu_v2.calendar_ids(
 cycle int not null, identity_key text not null, original_id text not null,
 primary key(cycle,identity_key),unique(cycle,original_id));
alter table wsu_v2.calendar_ids enable row level security;
revoke all on wsu_v2.calendar_ids from public,anon,authenticated;
create function wsu_v2.sync_feed(snapshot jsonb, old_token text, rotate boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare legacy public.scheduler_state%rowtype; guard wsu_v2.legacy_guard%rowtype;
 items jsonb; new_published jsonb; new_token uuid; cycle_year int:=(snapshot->>'start')::int;
begin
 select * into strict guard from wsu_v2.legacy_guard where singleton for update;
 select * into strict legacy from public.scheduler_state where id=1 for update;
 if legacy.revision<>guard.revision or legacy.feed_token::text<>old_token or
 md5(coalesce(legacy.published::text,'null'))<>guard.published_digest then
  raise exception 'Legacy schedule changed. Reconcile before publishing.';
 end if;
 if rotate then
  new_token:=gen_random_uuid();
  update public.scheduler_state set feed_token=new_token where id=1;
  update wsu_v2.head set token=new_token::text where singleton=true;
  return;
 end if;
 insert into wsu_v2.calendar_ids(cycle,identity_key,original_id)
 select cycle_year,coalesce(e->>'conferenceInternalId','recurring:'||(e->>'id')),e->>'id'
 from jsonb_array_elements(snapshot->'events') e
 where e->>'kind' not in ('No conference','Reserve','Open','Afternoon')
 on conflict(cycle,identity_key) do nothing;
 select jsonb_agg(jsonb_build_object(
  'id',m.original_id,'date',e->>'date','kind',e->>'kind','title',e->>'title',
  'presenter',coalesce(e->>'presenter','')) order by e->>'date')
 into items from jsonb_array_elements(snapshot->'events') e join wsu_v2.calendar_ids m
 on m.cycle=cycle_year and m.identity_key=coalesce(e->>'conferenceInternalId','recurring:'||(e->>'id'))
 where e->>'kind' not in ('No conference','Reserve','Open','Afternoon');
 if items is null or jsonb_array_length(items)<>(select count(*) from jsonb_array_elements(snapshot->'events') e
 where e->>'kind' not in ('No conference','Reserve','Open','Afternoon')) then
 raise exception 'Calendar identity mismatch';end if;
 new_published:=jsonb_build_object('start',cycle_year,'events',items);
 update public.scheduler_state set published=new_published where id=1;
 update wsu_v2.legacy_guard set published_digest=md5(new_published::text) where singleton=true;
end $$;
revoke all on function wsu_v2.sync_feed(jsonb,text,boolean) from public,anon,authenticated;
