-- Run only against an isolated exact V62 clone after applying migration 56.
-- Synthetic snapshots; no row mutations. This includes the installed full validator,
-- not merely the new predicate. Never run on real data.
begin;
do $test$
declare people jsonb:='[{"id":1,"name":"A"},{"id":2,"name":"B"},{"id":3,"name":"C"}]';
 players jsonb:='[1,2,3]'; base jsonb; before_state jsonb; after_state jsonb;
 rounds jsonb; finished jsonb; bad jsonb; rejected boolean;
begin
 rounds:='[
 {"variant":"Schnauz","entry_format":"schnauz-v1","losers":[1,2,3],"date":"2027-01-01T10:00:01Z","results":[{"id":1,"points":2},{"id":2,"points":2},{"id":3,"points":2}]},
 {"variant":"Schnauz","entry_format":"schnauz-v1","losers":[1,2,3],"date":"2027-01-01T10:00:02Z","results":[{"id":1,"points":1},{"id":2,"points":1},{"id":3,"points":1}]},
 {"variant":"Schnauz","entry_format":"schnauz-v1","losers":[1,2,3],"date":"2027-01-01T10:00:03Z","results":[{"id":1,"points":0},{"id":2,"points":0},{"id":3,"points":0}]}
 ]';
 base:=jsonb_build_object('id',123,'gameType','Schnauz','settings','{"type":"Schnauz"}'::jsonb,'players',players,'rounds','[]'::jsonb,'closed',false);
 finished:=base||jsonb_build_object('id',122,'closed',true,'date','2027-01-01T09:00:04Z','rounds',rounds||'[{"variant":"Schnauz","entry_format":"schnauz-v1","losers":[1,2],"date":"2027-01-01T10:00:04Z","results":[{"id":1,"points":-1},{"id":2,"points":-1},{"id":3,"points":0}]}]'::jsonb);
 -- Synthetic completed record is already committed and must stay byte-for-byte unchanged.
 before_state:=jsonb_build_object('people',people,'sessions',jsonb_build_array(jsonb_build_object('id',555,'gameType','Schnauz','games','[]'::jsonb,'extraHistory',jsonb_build_array(finished),'extraGames',jsonb_build_object('Schnauz',base||jsonb_build_object('rounds',rounds)))));
 after_state:=jsonb_set(before_state,'{sessions,0,extraGames,Schnauz}',base||jsonb_build_object('id',124));
 if not public.hh_is_schnauz_abort(after_state,before_state,0) then raise exception 'Exact abort rejected by predicate';end if;
 perform public.hh_validate_room_rules_v42(after_state,before_state,false);
 if after_state->'sessions'->0->'extraHistory' is distinct from before_state->'sessions'->0->'extraHistory' then raise exception 'Completed record changed';end if;
 for bad in select value from jsonb_array_elements(jsonb_build_array(
  jsonb_set(after_state,'{sessions,0,extraGames,Schnauz,id}','123'),
  jsonb_set(after_state,'{sessions,0,extraGames,Schnauz,players}','[1,3,2]'),
  jsonb_set(after_state,'{sessions,0,extraGames,Schnauz,settings}','{}'),
  jsonb_set(after_state,'{sessions,0,extraHistory}','[]'),
  jsonb_set(after_state,'{sessions,0,gameType}','"Bierkopf"'),
  jsonb_set(after_state,'{sessions,0,extraGames,Schnauz,rounds}',jsonb_build_array(rounds->0)),
  before_state #- '{sessions,0,extraGames,Schnauz}'
 )) loop
  if public.hh_is_schnauz_abort(bad,before_state,0) then raise exception 'Invalid abort predicate accepted';end if;
  rejected:=false;begin perform public.hh_validate_room_rules_v42(bad,before_state,false);exception when others then rejected:=true;end;
  if not rejected then raise exception 'Invalid multi-round reset accepted: %',bad;end if;
 end loop;
 if public.hh_is_schnauz_abort(after_state,after_state,0) then raise exception 'Empty sheet abort accepted';end if;
 if public.hh_is_schnauz_abort(after_state,jsonb_set(before_state,'{sessions,0,extraGames,Schnauz}',finished),0) then raise exception 'Completed sheet abort accepted';end if;
 if public.hh_is_schnauz_abort(after_state,before_state,1) then raise exception 'Wrong session accepted';end if;
 raise notice 'PASS Schnauz abort transition: exactly one active unfinished sheet reset, completed history retained, other transitions rejected.';
end $test$;
rollback;
