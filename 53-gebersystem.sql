-- V60: Euro room dealer assignment in the existing authenticated revision-locked RPC.
-- No data backfill, public grant or scoring changes.
begin;
create or replace function public.hh_dealer_trim(cur jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(m order by (m->>'at')::int),'[]'::jsonb)
 from jsonb_array_elements(coalesce(cur->'dealerRotationV1','[]')) m
 where (m->>'at')::int<=jsonb_array_length(cur->'rounds')
 and m->'seats'=cur->'players'
 and m->>'after'=case when (m->>'at')::int=0 then '' else 'id:'||(cur->'rounds'->((m->>'at')::int-1)->>'id') end;
$$;
create or replace function public.hh_dealer_choose(cur jsonb,players jsonb,player jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare at_round int:=jsonb_array_length(cur->'rounds'); marks jsonb;
begin
 if player is null or jsonb_typeof(player)<>'number' or not(players @> jsonb_build_array(player)) then raise exception 'Ungültiger Geber';end if;
 if player::text::numeric<=0 or player::text::numeric>9007199254740991 or player::text::double precision<=0 then raise exception 'Ungültiger Geber';end if;
 select coalesce(jsonb_agg(m order by (m->>'at')::int),'[]') into marks from jsonb_array_elements(public.hh_dealer_trim(cur)) m where (m->>'at')::int<at_round;
 if jsonb_array_length(marks)>=2048 then raise exception 'Zu viele Geberkorrekturen';end if;
 return marks||jsonb_build_array(jsonb_build_object('at',at_round,'after',case when at_round=0 then '' else 'id:'||(cur->'rounds'->(at_round-1)->>'id') end,'player',player,'seats',players));
end $$;
revoke all on function public.hh_dealer_choose(jsonb,jsonb,jsonb),public.hh_dealer_trim(jsonb) from public,anon,authenticated;

-- Validate optional ordinary-room metadata on the already-authorized payload
-- path. Old clients and all sheets without this key are unchanged.
create or replace function public.hh_dealer_validate(sheet jsonb,people jsonb) returns void
language plpgsql immutable set search_path='' as $$
declare marks jsonb; m jsonb; seat jsonb; n numeric;
begin
 if sheet is null or not(sheet?'dealerRotationV1') then return;end if;
 marks:=sheet->'dealerRotationV1';
 if jsonb_typeof(marks)<>'array' then raise exception 'Ungültige Geberhistorie';end if;
 if jsonb_array_length(marks)>2048 then raise exception 'Zu viele Geberkorrekturen';end if;
 for m in select jsonb_array_elements(marks) loop
  if jsonb_typeof(m)<>'object' or not(m ?& array['at','after','player','seats']) or (m-array['at','after','player','seats'])<>'{}'::jsonb then raise exception 'Ungültiger Geberdatensatz';end if;
  if jsonb_typeof(m->'at')<>'number' or jsonb_typeof(m->'after')<>'string' or jsonb_typeof(m->'player')<>'number' or jsonb_typeof(m->'seats')<>'array' then raise exception 'Ungültiger Gebertyp';end if;
  n:=(m->>'at')::numeric;
  if n<0 or n>1000000 or trunc(n)<>n or length(m->>'after')>83 or jsonb_array_length(m->'seats') not between 2 and 32 or not(m->'seats' @> jsonb_build_array(m->'player')) then raise exception 'Ungültige Geberzuordnung';end if;
  if jsonb_array_length(m->'seats')<>(select count(distinct value) from jsonb_array_elements(m->'seats')) then raise exception 'Doppelte Geberplätze';end if;
  for seat in select jsonb_array_elements(m->'seats') loop
   if jsonb_typeof(seat)<>'number' then raise exception 'Ungültiger Spielerplatz';end if;
   n:=seat::text::numeric;
   -- Player IDs in V59 are finite positive numbers, often fractional.
   -- Validate numeric bounds, then compare the exact stored JSONB number:
   -- no truncation/rounding/coercion of an existing player identity.
   if n<=0 or n>9007199254740991 or n::double precision<=0 then raise exception 'Ungültiger Spielerplatz';end if;
   if jsonb_typeof(people) is distinct from 'array' or not exists(select 1 from jsonb_array_elements(people) p where p->'id'=seat) then raise exception 'Unbekannter Spielerplatz';end if;
  end loop;
 end loop;
end $$;
create or replace function public.hh_dealer_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare session jsonb;sheet jsonb;
begin
 if jsonb_typeof(new.payload->'sessions')='array' then
  for session in select jsonb_array_elements(new.payload->'sessions') loop
   perform public.hh_dealer_validate(session->'current',new.payload->'people');
   perform public.hh_dealer_validate(session->'snSheet',new.payload->'people');
   perform public.hh_dealer_validate(session->'klSheet',new.payload->'people');
   if jsonb_typeof(session->'extraGames')='object' then
    for sheet in select value from jsonb_each(session->'extraGames') loop
     perform public.hh_dealer_validate(sheet,new.payload->'people');
    end loop;
   end if;
   if jsonb_typeof(session->'teamCurrentByType')='object' then
    for sheet in select value from jsonb_each(session->'teamCurrentByType') loop
     perform public.hh_dealer_validate(sheet,new.payload->'people');
    end loop;
   end if;
   -- Completed sheets may retain the optional marker in an archive. Validate
   -- those too, without changing their score identity or their protected JSON.
   for sheet in select value from jsonb_array_elements(
     case when jsonb_typeof(session->'games')='array' then session->'games' else '[]'::jsonb end) loop
    perform public.hh_dealer_validate(sheet,new.payload->'people');
   end loop;
   for sheet in select value from jsonb_array_elements(
     case when jsonb_typeof(session->'snHistory')='array' then session->'snHistory' else '[]'::jsonb end) loop
    perform public.hh_dealer_validate(sheet,new.payload->'people');
   end loop;
   for sheet in select value from jsonb_array_elements(
     case when jsonb_typeof(session->'klHistory')='array' then session->'klHistory' else '[]'::jsonb end) loop
    perform public.hh_dealer_validate(sheet,new.payload->'people');
   end loop;
   for sheet in select value from jsonb_array_elements(
     case when jsonb_typeof(session->'extraHistory')='array' then session->'extraHistory' else '[]'::jsonb end) loop
    perform public.hh_dealer_validate(sheet,new.payload->'people');
   end loop;
  end loop;
 end if;
 return new;
end $$;
create trigger hh_dealer_guard before insert or update of payload on public.hh_states for each row execute function public.hh_dealer_guard();
revoke all on function public.hh_dealer_validate(jsonb,jsonb),public.hh_dealer_guard() from public,anon,authenticated;

-- Geber metadata is not a score change. Preserve the exact installed
-- score-identity function, replacing only this one top-level field filter.
-- Independent dealer validation remains in the trigger above.
do $identity$
declare d text; anchor text:='(g-''teams''-''rounds'')';
begin
 select pg_get_functiondef('public.hh_score_identity(jsonb)'::regprocedure) into d;
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then raise exception 'V60 score identity differs from expected baseline; no migration applied';end if;
 execute replace(d,anchor,'(g-''teams''-''rounds''-''dealerRotationV1'')');
end $identity$;

-- Patch only five exact branches of the installed RPC, preserving prior migrations.
do $migration$
declare d text; pair text[];
begin
 select pg_get_functiondef('public.hh_euro_room(text,uuid,bigint,uuid,jsonb)'::regprocedure) into d;
 for pair in select array[old,new] from (values
 ($old$('get','activate','deactivate','configure','new','add','undo','finish')$old$,$new$('get','activate','deactivate','configure','new','add','undo','finish','dealer')$new$),
 ($old$('configure','new','add','undo','finish')$old$,$new$('configure','new','add','undo','finish','dealer')$new$),
 ($old$  elsif p_action='add' then$old$,$new$  elsif p_action='dealer' then
   if (cur->>'closed')::boolean or not(state_row.data->>'active')::boolean then raise exception 'Bitte eine neue Abrechnung starten';end if;
   perform public.hh_euro_players(players,payload->'people');
   cur:=jsonb_set(cur,'{dealerRotationV1}',public.hh_dealer_choose(cur,players,p_body->'player'));
  elsif p_action='add' then$new$),
 ($old$rs:=rs-(jsonb_array_length(rs)-1);cur:=cur||jsonb_build_object('rounds',rs,'totals',public.hh_euro_totals(rs));$old$,$new$rs:=rs-(jsonb_array_length(rs)-1);cur:=cur||jsonb_build_object('rounds',rs,'totals',public.hh_euro_totals(rs));
   if cur?'dealerRotationV1' then cur:=jsonb_set(cur,'{dealerRotationV1}',public.hh_dealer_trim(cur));end if;$new$),
 ($old$if not(cur->>'closed')::boolean then cur:=cur||jsonb_build_object('config',cfg,'players',players);end if;$old$,$new$if not(cur->>'closed')::boolean then if players is distinct from cur->'players' then cur:=cur-'dealerRotationV1';end if;cur:=cur||jsonb_build_object('config',cfg,'players',players);end if;$new$)
 ) changes(old,new) loop
  if (length(d)-length(replace(d,pair[1],'')))/length(pair[1])<>1 then raise exception 'V60 RPC differs from expected baseline; no migration applied';end if;
  d:=replace(d,pair[1],pair[2]);
 end loop;
 execute d;
end $migration$;
revoke all on function public.hh_euro_room(text,uuid,bigint,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hh_euro_room(text,uuid,bigint,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
