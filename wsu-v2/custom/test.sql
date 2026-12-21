do $test$
declare who uuid:=(select uid from wsu_stage.members where access='admin' limit 1);
 k uuid:=gen_random_uuid(); d jsonb:='{"name":"Spring","start":"2027-01-01","end":"2027-06-30","items":{}}'; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',who::text,true);
 r:=public.wsu_custom('save',k,0,d);
 if r->>'rev'<>'1' or not (public.wsu_custom('list') @> jsonb_build_array(jsonb_build_object('id',k,'doc',d))) then raise exception 'roundtrip'; end if;
 perform public.wsu_custom('save',k,1,d);
 begin perform public.wsu_custom('save',k,1,d); raise exception 'stale accepted'; exception when others then if sqlerrm not like 'Calendar changed%' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin perform public.wsu_custom('list'); raise exception 'nonmember accepted'; exception when others then if sqlerrm <> 'Active account required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',who::text,true);
 perform public.wsu_custom('delete',k,2);
 if exists(select 1 from wsu_stage.personal_calendars where id=k) or has_function_privilege('anon','public.wsu_custom(text,uuid,integer,jsonb)','execute') then raise exception 'access or deletion'; end if;
end $test$;
select 'passed' as checks;
rollback;
