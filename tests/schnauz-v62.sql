-- Synthetic, rollback-only checks for migration 55; no room/profile writes.
begin;
do $test$
declare people jsonb:='[{"id":1.125,"name":"A"},{"id":2,"name":"B"},{"id":3,"name":"C"}]'; ids jsonb:='[1.125,2,3]';
  sheet jsonb; swimmers jsonb; final jsonb; bad jsonb; rs jsonb:='[]'; r jsonb; i int; rejected boolean; stats jsonb; masked jsonb;
begin
 sheet:=jsonb_build_object('id',123,'gameType','Schnauz','settings','{"type":"Schnauz"}'::jsonb,'players',ids,'rounds','[]'::jsonb,'closed',false);
 perform public.hh_rule_extra(sheet,'Schnauz',people);
 for i in 1..3 loop
  r:=jsonb_build_object('variant','Schnauz','entry_format','schnauz-v1','losers',ids,'date','2027-01-01T10:00:0'||i||'Z','results',jsonb_build_array(jsonb_build_object('id',1.125,'points',3-i),jsonb_build_object('id',2,'points',3-i),jsonb_build_object('id',3,'points',3-i)));
  rs:=rs||jsonb_build_array(r);
  perform public.hh_rule_extra(sheet||jsonb_build_object('rounds',rs),'Schnauz',people);
 end loop;
 swimmers:=sheet||jsonb_build_object('rounds',rs);
 r:=jsonb_build_object('variant','Schnauz','entry_format','schnauz-v1','losers','[1.125,2]'::jsonb,'date','2027-01-01T10:00:04Z','results','[{"id":1.125,"points":-1},{"id":2,"points":-1},{"id":3,"points":0}]'::jsonb);
 final:=swimmers||jsonb_build_object('closed',true,'rounds',rs||jsonb_build_array(r));
 perform public.hh_rule_extra(final,'Schnauz',people,true);
 stats:=public.hh_extra_statistics(final);
 if (select count(*) from jsonb_array_elements(stats) e where e->>'won'='true')<>1 or not exists(select 1 from jsonb_array_elements(stats) e where e->'id'='3'::jsonb and e->'points'='1'::jsonb and e->>'won'='true') then raise exception 'Schnauz Statistik falsch';end if;
 masked:=public.hh_public_score_fields(jsonb_build_object('extraGames',jsonb_build_object('Schnauz',final)));
 if masked->'extraGames'->'Schnauz' is null or masked->'extraGames'->'Schnauz'->'rounds'->0?'losers' then raise exception 'Schnauz Zuschauer-Projektion falsch';end if;
 for bad in select value from jsonb_array_elements(jsonb_build_array(
  final||jsonb_build_object('closed',false),
  jsonb_set(final,'{rounds,3,losers}','[1.125,2,3]'),
  jsonb_set(final,'{rounds,3,results,2,points}','-1'),
  jsonb_set(final,'{rounds,3,results,2,points}','1'),
  jsonb_set(final,'{rounds,3,losers}','[1.125,1.125]'),
  jsonb_set(final,'{rounds,3,losers}','[99]'),
  jsonb_set(final,'{rounds,3,losers}','[]'),
  jsonb_set(final,'{rounds,3,entry_format}','"old"'),
  jsonb_set(final,'{players}','[1.125,2]'),
  jsonb_set(final,'{players}','[1.125,2,2]'),
  final||jsonb_build_object('rounds',final->'rounds'||jsonb_build_array(r)),
  swimmers||jsonb_build_object('closed',true)
 )) loop
  rejected:=false;begin perform public.hh_rule_extra(bad,'Schnauz',people);exception when others then rejected:=true;end;
  if not rejected then raise exception 'Schnauz unzulässiger Zustand wurde akzeptiert: %',bad;end if;
 end loop;
 raise notice 'PASS Schnauz SQL: Vorbereitung, 3 gemeinsame Verluste, Schwimmer, zwei Ausscheidungen bei verbleibendem Sieger, Statistik/Projektion und 12 ungültige Fälle.';
end $test$;
do $transition$
declare people jsonb:='[{"id":1.125,"name":"A"},{"id":2,"name":"B"},{"id":3,"name":"C"}]'; ids jsonb:='[1.125,2,3]';
  sheet jsonb; body jsonb; first jsonb; swimmers jsonb; final jsonb; rs jsonb:='[]'; r jsonb; a jsonb; old jsonb; next jsonb; bad jsonb; i int; rejected boolean;
begin
 sheet:=jsonb_build_object('id',123,'gameType','Schnauz','settings','{"type":"Schnauz"}'::jsonb,'players',ids,'rounds','[]'::jsonb,'closed',false);
 a:=jsonb_build_object('id',555,'gameType','Schnauz','games','[]'::jsonb,'extraHistory','[]'::jsonb,'extraGames',jsonb_build_object('Schnauz',sheet));
 body:=jsonb_build_object('people',people,'sessions',jsonb_build_array(a));
 perform public.hh_validate_room_rules_v42(body,'{}',false);
 old:=body;
 for i in 1..3 loop
  r:=jsonb_build_object('variant','Schnauz','entry_format','schnauz-v1','losers',ids,'date','2027-01-01T10:00:0'||i||'Z','results',jsonb_build_array(jsonb_build_object('id',1.125,'points',3-i),jsonb_build_object('id',2,'points',3-i),jsonb_build_object('id',3,'points',3-i)));
  rs:=rs||jsonb_build_array(r);
  next:=jsonb_set(body,'{sessions,0,extraGames,Schnauz,rounds}',rs);
  perform public.hh_validate_room_rules_v42(next,old,false);
  old:=next;
  if i=1 then first:=next;end if;
 end loop;
 swimmers:=old;
 r:=jsonb_build_object('variant','Schnauz','entry_format','schnauz-v1','losers','[1.125,2]'::jsonb,'date','2027-01-01T10:00:04Z','results','[{"id":1.125,"points":-1},{"id":2,"points":-1},{"id":3,"points":0}]'::jsonb);
 final:=sheet||jsonb_build_object('closed',true,'rounds',rs||jsonb_build_array(r),'date','2027-01-01T10:00:04Z');
 next:=jsonb_set(jsonb_set(swimmers,'{sessions,0,extraGames,Schnauz}',final),'{sessions,0,extraHistory}',jsonb_build_array(final));
 perform public.hh_validate_room_rules_v42(next,swimmers,false);
 for bad in select value from jsonb_array_elements(jsonb_build_array(
  jsonb_set(first,'{sessions,0,gameType}','"Bierkopf"'),
  jsonb_set(first,'{sessions,0,games}','[{"gameType":"Bierkopf"}]'),
  jsonb_set(first,'{sessions,0,current}','{"scores":[5,0],"rounds":[{"winner":0,"points":5}],"closed":false}'),
  jsonb_set(swimmers,'{sessions,0,extraGames,Schnauz}',final)
 )) loop
  rejected:=false;begin perform public.hh_validate_room_rules_v42(bad,case when bad->'sessions'->0->'extraGames'->'Schnauz'->>'closed'='true' then swimmers else first end,false);exception when others then rejected:=true;end;
  if not rejected then raise exception 'Schnauz unzulässiger Übergang wurde akzeptiert';end if;
 end loop;
 rejected:=false;begin perform public.hh_validate_room_rules_v42(swimmers,body,false);exception when others then rejected:=true;end;
 if not rejected then raise exception 'Schnauz Mehrfachbuchung akzeptiert';end if;
 raise notice 'PASS Schnauz Übergänge: echte Rundenfortschritte, Abschlussarchiv, Stale-Client-Schutz und Mehrfachbuchungs-Sperre.';
end $transition$;
rollback;
