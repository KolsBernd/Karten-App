-- V62: Schnauz manual life-tracking, on the existing authenticated revision
-- writer. Additive rule and projection changes; no user data or grants modified.
begin;
create or replace function public.hh_rule_schnauz(sheet jsonb,people jsonb,finished boolean default false) returns void
language plpgsql immutable set search_path='' as $rule$
declare ids jsonb:=sheet->'players'; rounds jsonb:=sheet->'rounds'; r jsonb; x jsonb; loser jsonb;
 n int; i int; lives int[]; active int; selected int; done boolean:=false;
begin
 if jsonb_typeof(sheet) is distinct from 'object' or sheet->>'gameType' is distinct from 'Schnauz' or sheet->'settings' is distinct from '{"type":"Schnauz"}'::jsonb or jsonb_typeof(rounds) is distinct from 'array' or jsonb_array_length(rounds)>35 then raise exception 'Ungültige Schnauz-Partie';end if;
 perform public.hh_rule_roster(ids,people,case when jsonb_array_length(rounds)>0 or finished then 3 else 0 end,9);
 n:=jsonb_array_length(ids);lives:=array_fill(3,array[n]);active:=n;
 for r in select value from jsonb_array_elements(rounds) loop
  if done then raise exception 'Schnauz bereits beendet';end if;
  if r->>'entry_format' is distinct from 'schnauz-v1' or r->>'variant' is distinct from 'Schnauz' or jsonb_typeof(r->'losers') is distinct from 'array' or jsonb_array_length(r->'losers') not between 1 and n or jsonb_array_length(r->'losers')<>(select count(distinct value) from jsonb_array_elements(r->'losers')) then raise exception 'Bitte mindestens einen eindeutigen Verlierer markieren';end if;
  if jsonb_typeof(r->'results') is distinct from 'array' or jsonb_array_length(r->'results')<>n then raise exception 'Schnauz braucht den Lebensstand aller Spieler';end if;
  selected:=0;
  for i in 1..n loop
   if r->'losers' @> jsonb_build_array(ids->(i-1)) then
    if lives[i]<0 then raise exception 'Ausgeschiedener Spieler kann kein Leben mehr verlieren';end if;
    selected:=selected+1;lives[i]:=lives[i]-1;
    if lives[i]<0 then active:=active-1;end if;
   end if;
   x:=r->'results'->(i-1);
   if jsonb_typeof(x) is distinct from 'object' or x->'id' is distinct from ids->(i-1) or x->'points' is distinct from to_jsonb(lives[i]) or (x-array['id','points'])<>'{}'::jsonb then raise exception 'Schnauz: je markiertem Spieler genau ein Leben abziehen';end if;
  end loop;
  if selected<>jsonb_array_length(r->'losers') then raise exception 'Unbekannter Schnauz-Verlierer';end if;
  if active=0 then raise exception 'Bei Gleichstand weiterspielen; mindestens ein Spieler muss übrig bleiben';end if;
  done:=active=1;
 end loop;
 if jsonb_typeof(sheet->'closed') is distinct from 'boolean' or (sheet->>'closed')::boolean is distinct from done or (finished and not done) then raise exception 'Schnauz: falscher Abschlussstatus';end if;
end $rule$;
revoke all on function public.hh_rule_schnauz(jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.hh_rule_schnauz(jsonb,jsonb,boolean) to service_role;

-- Fail closed if a catalog function does not match the reviewed V61 body.
-- CREATE OR REPLACE keeps existing function identity and ACLs.
do $patch$
declare change record;def text;updated text;
begin
 for change in select * from (values
 ('public.hh_rule_extra(jsonb,text,jsonb,boolean)'::regprocedure,
  $old$ if kind is distinct from 'Krawallo' then$old$,
  $new$ if kind='Schnauz' then perform public.hh_rule_schnauz(sheet,people,finished);return;end if;
 if kind is distinct from 'Krawallo' then$new$),
 ('public.hh_validate_room_rules_v42(jsonb,jsonb,boolean)'::regprocedure,
  $old$kind not in('Bierkopf','Schleifer','Schniffelkopf','Klopfer','21 rückwärts','Schafkopf','Krawallo')$old$,
  $new$kind not in('Bierkopf','Schleifer','Schniffelkopf','Klopfer','21 rückwärts','Schafkopf','Krawallo','Schnauz')$new$),
 ('public.hh_validate_room_rules_v42(jsonb,jsonb,boolean)'::regprocedure,
  $old$  foreach key in array array['games','snHistory','klHistory'] loop$old$,
  $new$  -- Older cached clients must not add team rounds while Schnauz is selected or leave an active game.
  if not admin_replace and old_a->>'gameType'='Schnauz' then
   if kind<>'Schnauz' and old_a->'extraGames'->'Schnauz'->>'closed'='false' and coalesce(jsonb_array_length(old_a->'extraGames'->'Schnauz'->'rounds'),0)>0 then raise exception 'Schnauz zuerst beenden; bitte App aktualisieren';end if;
   if kind='Schnauz' and (public.hh_score_identity(a->'current') is distinct from public.hh_score_identity(old_a->'current') or a->'games' is distinct from old_a->'games') then raise exception 'Schnauz erfasst keine Team-Punkte; bitte App aktualisieren';end if;
  end if;
  foreach key in array array['games','snHistory','klHistory'] loop$new$),
 ('public.hh_validate_room_rules_v42(jsonb,jsonb,boolean)'::regprocedure,
  $old$   perform public.hh_rule_extra(sheet,variant,people);$old$,
  $new$   perform public.hh_rule_extra(sheet,variant,people);
   if variant='Schnauz' and not admin_replace then
    if jsonb_array_length(sheet->'rounds')>(case when oldsheet->>'closed'='true' then 1 else coalesce(jsonb_array_length(oldsheet->'rounds'),0)+1 end) then raise exception 'Schnauz: nur eine Verlust-Runde je Speicheraktion';end if;
    if kind<>'Schnauz' and jsonb_array_length(sheet->'rounds')>(case when oldsheet->>'closed'='true' then 0 else coalesce(jsonb_array_length(oldsheet->'rounds'),0) end) then raise exception 'Schnauz muss als aktuelle Spielart gewählt sein';end if;
    if sheet->>'closed'='true' and oldsheet->>'closed' is distinct from 'true' and not exists(select 1 from jsonb_array_elements(coalesce(a->'extraHistory','[]')) h where h->'id'=sheet->'id' and h->>'gameType'='Schnauz' and h->>'closed'='true' and h->'rounds'=sheet->'rounds' and h->'players'=sheet->'players') then raise exception 'Schnauz-Sieger muss mit Abschluss archiviert werden';end if;
   end if;$new$),
 ('public.hh_reopen_last_game(uuid,bigint,text)'::regprocedure,
  $old$elsif p_game in('21 rückwärts','Schafkopf','Krawallo')$old$,
  $new$elsif p_game in('21 rückwärts','Schafkopf','Krawallo','Schnauz')$new$),
 ('public.hh_extra_statistics(jsonb)'::regprocedure,
  $old$case when g->>'gameType'='21 rückwärts' then 21-(x->>'points')::numeric else$old$,
  $new$case when g->>'gameType'='21 rückwärts' then 21-(x->>'points')::numeric when g->>'gameType'='Schnauz' then case when (x->>'points')::numeric>=0 then 1 else 0 end else$new$),
 ('public.hh_global_statistics_v10(text,integer)'::regprocedure,
  $old$p_game not in ('all','Bierkopf','Schleifer','Schniffelkopf','Klopfer','Schafkopf','21 rückwärts','Krawallo')$old$,
  $new$p_game not in ('all','Bierkopf','Schleifer','Schniffelkopf','Klopfer','Schafkopf','21 rückwärts','Krawallo','Schnauz')$new$),
 ('public.hh_global_statistics_v10(text,integer)'::regprocedure,
  $old$type in ('Schniffelkopf','Klopfer','Schafkopf','21 rückwärts','Krawallo')$old$,
  $new$type in ('Schniffelkopf','Klopfer','Schafkopf','21 rückwärts','Krawallo','Schnauz')$new$),
 ('public.hh_global_statistics_v10(text,integer)'::regprocedure,
  $old$type in('Schafkopf','21 rückwärts','Krawallo')$old$,
  $new$type in('Schafkopf','21 rückwärts','Krawallo','Schnauz')$new$),
 ('public.hh_profile_metrics(uuid)'::regprocedure,
  $old$kind in('Schniffelkopf','Klopfer','Schafkopf','21 rückwärts')$old$,
  $new$kind in('Schniffelkopf','Klopfer','Schafkopf','21 rückwärts','Schnauz')$new$),
 ('public.hh_profile_metrics(uuid)'::regprocedure,
  $old$kind in('Schafkopf','21 rückwärts')$old$,
  $new$kind in('Schafkopf','21 rückwärts','Schnauz')$new$),
 ('public.hh_public_score_fields(jsonb,integer)'::regprocedure,
  $old$'21 rückwärts','Krawallo','announcement'$old$,
  $new$'21 rückwärts','Krawallo','Schnauz','announcement'$new$)
 ) changes(proc,old,new)
 loop
  select pg_get_functiondef(change.proc) into def;
  if (length(def)-length(replace(def,change.old,'')))/length(change.old)<>1 then raise exception 'V62: unerwartete RPC-Definition für %; Migration abgebrochen',change.proc;end if;
  updated:=replace(def,change.old,change.new);
  execute updated;
 end loop;
end $patch$;
-- Existing preservation trigger already reads hh_extra_statistics for all extras.
-- Extend only the known old type whitelist; do not broaden other constraints.
alter table public.hh_saved_player_results drop constraint hh_saved_player_results_game_type_check;
alter table public.hh_saved_player_results add constraint hh_saved_player_results_game_type_check check(game_type in('Bierkopf','Schleifer','Schniffelkopf','Klopfer','Schafkopf','21 rückwärts','Krawallo','Schnauz'));
notify pgrst,'reload schema';
commit;
