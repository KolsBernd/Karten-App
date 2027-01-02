-- Scope: atomic cancellation of exactly the current unfinished Schnauz sheet.
-- Reuse the authenticated, revision-checked room writer. Do not change grants,
-- archive records or the existing generic progress rules for any other game.
begin;
create or replace function public.hh_is_schnauz_abort(body jsonb,previous jsonb,sid int)
returns boolean language plpgsql immutable set search_path='' as $rule$
declare old_a jsonb; a jsonb; oldsheet jsonb; sheet jsonb; n numeric;
begin
 if jsonb_typeof(body->'sessions') is distinct from 'array' or jsonb_typeof(previous->'sessions') is distinct from 'array' then return false;end if;
 if sid<0 or sid<>jsonb_array_length(body->'sessions')-1 or sid<>jsonb_array_length(previous->'sessions')-1 then return false;end if;
 a:=body->'sessions'->sid;old_a:=previous->'sessions'->sid;
 if a->>'gameType' is distinct from 'Schnauz' or old_a->>'gameType' is distinct from 'Schnauz' then return false;end if;
 oldsheet:=old_a->'extraGames'->'Schnauz';sheet:=a->'extraGames'->'Schnauz';
 if jsonb_typeof(oldsheet) is distinct from 'object' or jsonb_typeof(sheet) is distinct from 'object' then return false;end if;
 if oldsheet->>'closed' is distinct from 'false' or sheet->>'closed' is distinct from 'false'
  or jsonb_typeof(oldsheet->'rounds') is distinct from 'array' or sheet->'rounds' is distinct from '[]'::jsonb then return false;end if;
 if jsonb_array_length(oldsheet->'rounds')<1 or sheet->'players' is distinct from oldsheet->'players' or sheet->'settings' is distinct from oldsheet->'settings' then return false;end if;
 if jsonb_typeof(sheet->'id') is distinct from 'number' or jsonb_typeof(oldsheet->'id') is distinct from 'number' or sheet->'id'=oldsheet->'id' then return false;end if;
 n:=(sheet->>'id')::numeric;if n<=0 or n>9007199254740991 or n<>trunc(n) then return false;end if;
 if (sheet-'dealerRotationV1') is distinct from jsonb_build_object('id',sheet->'id','players',oldsheet->'players','rounds','[]'::jsonb,'closed',false,'gameType','Schnauz','settings','{"type":"Schnauz"}'::jsonb) then return false;end if;
 -- Nothing else may be altered as part of this exceptional transition.
 return (body #- array['sessions',sid::text,'extraGames','Schnauz']) is not distinct from (previous #- array['sessions',sid::text,'extraGames','Schnauz']);
end $rule$;
revoke all on function public.hh_is_schnauz_abort(jsonb,jsonb,int) from public,anon,authenticated;

-- Fail closed if installed V62 validator differs from the reviewed anchors.
-- The exact staged V62 hh_rule_progress already accepts an empty sheet.
-- All existing progress, no-replay, game rule and dealer checks remain active.
do $patch$
declare def text; pair text[];
begin
 select pg_get_functiondef('public.hh_validate_room_rules_v42(jsonb,jsonb,boolean)'::regprocedure) into def;
 -- Exact V62 baseline verified in the separately authorized staging project.
 if md5(def) is distinct from '4c505b2f52cb71a97e41ff4b53cdb58a' then raise exception 'Schnauz-Abbruch: V62-Basis stimmt nicht; Migration nicht angewendet';end if;
 for pair in select array[old,new] from (values
 ($old$and (not(coalesce(a->'extraGames','{}')?q.key) or jsonb_array_length(coalesce(a->'extraGames'->q.key->'rounds','[]'))<jsonb_array_length(coalesce(q.value->'rounds','[]'))-1))$old$,
  $new$and not (q.key='Schnauz' and public.hh_is_schnauz_abort(body,previous,sid)) and (not(coalesce(a->'extraGames','{}')?q.key) or jsonb_array_length(coalesce(a->'extraGames'->q.key->'rounds','[]'))<jsonb_array_length(coalesce(q.value->'rounds','[]'))-1))$new$)
 ) changes(old,new)
 loop
  if def is null or (length(def)-length(replace(def,pair[1],'')))/length(pair[1])<>1 then raise exception 'Schnauz-Abbruch: unerwartete V62-Regeldefinition; Migration nicht angewendet';end if;
  def:=replace(def,pair[1],pair[2]);
 end loop;
 execute def;
end $patch$;
notify pgrst,'reload schema';
commit;
