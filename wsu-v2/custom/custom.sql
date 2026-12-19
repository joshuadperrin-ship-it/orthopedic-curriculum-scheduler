-- Install only on the selected environment, after the scheduler membership schema.
begin;
create table if not exists wsu_v2.personal_calendars(
 owner uuid not null references auth.users(id) on delete cascade,
 id uuid not null, rev integer not null, body jsonb not null,
 primary key(owner,id));
alter table wsu_v2.personal_calendars enable row level security;
revoke all on wsu_v2.personal_calendars from public,anon,authenticated;
create or replace function public.wsu_custom(op text, cid uuid default null, expected integer default 0, doc jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb; n integer;
begin
 if actor is null or not exists(select 1 from wsu_v2.members where uid=actor and access in ('admin','editor','viewer')) then raise exception 'Active account required'; end if;
 if op='list' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'rev',rev,'doc',body) order by body->>'start' desc),'[]') into result from wsu_v2.personal_calendars where owner=actor;
  return result;
 end if;
 if cid is null then raise exception 'Calendar ID required'; end if;
 if op='delete' then
  delete from wsu_v2.personal_calendars where owner=actor and id=cid and rev=expected returning rev into n;
 elsif op='save' then
  if not coalesce(jsonb_typeof(doc)='object' and length(trim(doc->>'name')) between 1 and 100
   and octet_length(doc::text)<1000000 and jsonb_typeof(doc->'items')='object'
   and (doc->>'end')::date-(doc->>'start')::date between 0 and 3652,false)
   then raise exception 'Invalid custom calendar'; end if;
  if expected=0 then
   insert into wsu_v2.personal_calendars values(actor,cid,1,doc) on conflict do nothing returning rev into n;
  else
   update wsu_v2.personal_calendars set rev=rev+1,body=doc where owner=actor and id=cid and rev=expected returning rev into n;
  end if;
 else raise exception 'Invalid operation'; end if;
 if n is null then raise exception 'Calendar changed elsewhere. Download a backup, then reload.'; end if;
 return jsonb_build_object('rev',n);
end $$;
revoke all on function public.wsu_custom(text,uuid,integer,jsonb) from public,anon;
grant execute on function public.wsu_custom(text,uuid,integer,jsonb) to authenticated;
commit;
