begin;
do $$declare def text;begin
 if to_regprocedure('public.hh_krawallo_points_v56(text,text,integer)') is null then
  select pg_get_functiondef('public.hh_krawallo_points(text,text,integer)'::regprocedure) into def;
  execute replace(def,'FUNCTION public.hh_krawallo_points(', 'FUNCTION public.hh_krawallo_points_v56(');
 end if;
 select pg_get_functiondef('public.hh_krawallo_points(text,text,integer)'::regprocedure) into def;
 execute replace(def,'when ''Schneider angesagt'' then 6+','when ''Schneider angesagt'' then 5+');
 select pg_get_functiondef('public.hh_rule_extra(jsonb,text,jsonb,boolean)'::regprocedure) into def;
 if position('hh_krawallo_points_v56' in def)=0 then
  if position('award:=public.hh_krawallo_points(' in def)=0 then raise exception 'Krawallo-Prüfung unerwartet';end if;
  execute replace(def,'award:=public.hh_krawallo_points(r->>''announcement'',r->>''result'',public.hh_rule_int(r->''shots'',0,10));','award:=case when r->>''scoring_version''=''3'' then public.hh_krawallo_points(r->>''announcement'',r->>''result'',public.hh_rule_int(r->''shots'',0,10)) else public.hh_krawallo_points_v56(r->>''announcement'',r->>''result'',public.hh_rule_int(r->''shots'',0,10)) end;');
 end if;
 select pg_get_functiondef('public.hh_validate_room_rules(jsonb,jsonb,boolean)'::regprocedure) into def;
 if position('Neue Krawallo-Wertung erforderlich' in def)=0 then
  if position('if i<old_n then continue;end if;' in def)=0 then raise exception 'Eingangsprüfung unerwartet';end if;
  execute replace(def,'if i<old_n then continue;end if;','if i<old_n then continue;end if; if kind=''Krawallo'' and r->>''scoring_version'' is distinct from ''3'' then raise exception ''Neue Krawallo-Wertung erforderlich. Bitte App aktualisieren.'';end if;');
 end if;
end$$;
revoke all on function public.hh_krawallo_points_v56(text,text,integer) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
