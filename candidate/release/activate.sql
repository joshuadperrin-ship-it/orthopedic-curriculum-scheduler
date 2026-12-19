-- Part of the import transaction only. Never run separately.
-- Retire direct access to the prior client. Existing rows remain intact.
revoke all on function public.save_schedule(integer,jsonb,boolean) from public,anon,authenticated;
revoke all on table public.scheduler_members,public.scheduler_state from public,anon,authenticated;
alter policy own_membership on public.scheduler_members
 using(user_id=(select auth.uid()));
alter policy read_state on public.scheduler_state
 using(exists(select 1 from public.scheduler_members m where m.user_id=(select auth.uid())));

-- Retain the token contract but project only the fields the calendar needs,
-- including when the most recent publication predates this release.
create or replace function public.calendar_feed(token uuid)
returns jsonb language sql security definer stable set search_path='' as $feed$
 select jsonb_build_object('start',s.published->'start','events',
  coalesce((select jsonb_agg(jsonb_build_object(
    'id',e->>'id','date',e->>'date','kind',e->>'kind',
    'title',e->>'title','presenter',coalesce(e->>'presenter','')) order by n)
    from jsonb_array_elements(s.published->'events') with ordinality as event(e,n)
    where e->>'kind' not in ('Open','Reserve','No conference','Afternoon')), '[]'::jsonb))
 from public.scheduler_state s
 where s.id=1 and token is not null and s.feed_token=token
 and jsonb_typeof(s.published->'events')='array'
$feed$;
revoke all on function public.calendar_feed(uuid) from public,anon,authenticated;
grant execute on function public.calendar_feed(uuid) to anon,authenticated;
grant execute on function public.wsu_v2_request(text,jsonb) to authenticated;

do $verify$
declare r text;
begin
 foreach r in array array['anon','authenticated'] loop
  if has_function_privilege(r,'public.save_schedule(integer,jsonb,boolean)','EXECUTE')
   or has_any_column_privilege(r,'public.scheduler_state','SELECT,INSERT,UPDATE')
   or has_any_column_privilege(r,'public.scheduler_members','SELECT,INSERT,UPDATE')
   or has_table_privilege(r,'public.scheduler_state','DELETE,TRUNCATE')
   or has_table_privilege(r,'public.scheduler_members','DELETE,TRUNCATE')
   or has_schema_privilege(r,'wsu_v2','USAGE')
   then raise exception 'Unexpected direct scheduler privileges for %',r; end if;
 end loop;
 if has_function_privilege('anon','public.wsu_v2_request(text,jsonb)','EXECUTE')
  then raise exception 'Unexpected anonymous access';end if;
end $verify$;
