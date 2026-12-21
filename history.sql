-- Apply before the client. Abort if the installed RPC has a different layout.
alter table wsu_v2.history add column if not exists save_note text,
 add column if not exists change_summary text;
do $patch$
declare src text:=pg_get_functiondef('public.wsu_v2_request(text,jsonb)'::regprocedure);
begin
 if position('''state'',prev)' in src)=0 or position('''at'',at)' in src)=0
 or position('history(rev,author,draft) values(h.rev,actor,jsonb_set' in src)=0 then
 raise exception 'Unexpected scheduler RPC. Inspect before upgrading.';end if;
 src:=replace(src,'''state'',prev)','''state'',prev,''published'',h.published)');
 src:=replace(src,'''at'',at)','''at'',at,''published'',h.published,''note'',r.save_note,''summary'',r.change_summary)');
 src:=replace(src,'history(rev,author,draft) values(h.rev,actor,jsonb_set',
 'history(rev,author,save_note,change_summary,draft) values(h.rev,actor,left(payload->>''note'',180),left(payload->>''summary'',500),jsonb_set');
 execute src;
end $patch$;
