-- V61: only Bierkopf tournaments allow an empty locality. Existing data,
-- privileges, token limits, locks, scoring functions and stricter other games stay intact.
begin;
do $constraint$
declare def text;
begin
 select pg_get_constraintdef(oid) into def from pg_constraint where conrelid='public.hh_tournament_guests'::regclass and conname='hh_tournament_guests_locality_check';
 if def is distinct from 'CHECK (((char_length(TRIM(BOTH FROM locality)) >= 1) AND (char_length(TRIM(BOTH FROM locality)) <= 100)))' then
  raise exception 'V61: unerwartete Gast-Ort-Prüfung; Migration abgebrochen';
 end if;
end $constraint$;
alter table public.hh_tournament_guests drop constraint hh_tournament_guests_locality_check;
alter table public.hh_tournament_guests add constraint hh_tournament_guests_locality_check check(char_length(trim(locality)) between 0 and 100);

-- Keep the existing no-argument helpers strictly unchanged for old clients.
create function public.hh_tournament_profile_ready(p_game text) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then return false;end if;
 return exists(select 1 from public.hh_account_details where user_id=auth.uid() and trim(first_name)<>'' and trim(last_name)<>'' and (p_game='Bierkopf' or trim(locality)<>'') and gender in('female','male','diverse'));
end $$;
create function public.hh_require_tournament_profile(p_game text) returns void
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.hh_tournament_profile_ready(p_game) then
  if p_game='Bierkopf' then raise exception 'TURNIER_PROFIL: Bitte Nachname und Geschlecht im Profil ergänzen.';end if;
  raise exception 'TURNIER_PROFIL: Bitte Nachname, Ortschaft und Geschlecht im Profil ergänzen.';
 end if;
end $$;
revoke all on function public.hh_tournament_profile_ready(text) from public,anon,authenticated;
grant execute on function public.hh_tournament_profile_ready(text) to authenticated;
revoke all on function public.hh_require_tournament_profile(text) from public,anon,authenticated;

-- Patch catalog-derived current RPC definitions, exact once-only anchors.
-- Any drift aborts the whole migration; no wholesale replacement or old version downgrade.
do $patch$
declare change record;def text;
begin
 for change in select * from (values
 ('public.hh_tournament_guest(text,uuid,jsonb)'::regprocedure,
  $old$declare result jsonb;begin$old$,
  $new$declare result jsonb;kind text;town text;begin$new$),
 ('public.hh_tournament_guest(text,uuid,jsonb)'::regprocedure,
  $old$  insert into public.hh_tournament_guests(first_name,last_name,locality,created_by) values(trim(p_body->>'first'),trim(p_body->>'last'),trim(p_body->>'locality'),auth.uid()) returning to_jsonb(hh_tournament_guests) into result;return result;$old$,
  $new$  kind:='Schafkopf';
  if p_id is not null then
   select coalesce(t.settings->>'game','Bierkopf') into kind from public.hh_tournaments t where t.id=p_id and t.created_by=auth.uid() and t.status='draft' for update;
   if not found then raise exception 'Nur der eigene vorbereitete Turnierkontext erlaubt eine Gastanlage';end if;
  end if;
  town:=trim(coalesce(p_body->>'locality',''));
  if char_length(town)>100 or town ~ '[[:cntrl:]]' or (kind is distinct from 'Bierkopf' and town='') then raise exception 'Ortschaft bitte vollständig und gültig eingeben';end if;
  insert into public.hh_tournament_guests(first_name,last_name,locality,created_by) values(trim(p_body->>'first'),trim(p_body->>'last'),town,auth.uid()) returning to_jsonb(hh_tournament_guests) into result;return result;$new$),
 ('public.hh_table_capture(text,uuid,text,jsonb)'::regprocedure,
  $old$first:=trim(p_body->>'first');last:=trim(p_body->>'last');town:=trim(p_body->>'locality');$old$,
  $new$first:=trim(p_body->>'first');last:=trim(p_body->>'last');town:=trim(coalesce(p_body->>'locality',''));$new$),
 ('public.hh_table_capture(text,uuid,text,jsonb)'::regprocedure,
  $old$coalesce(length(town),0) not between 1 and 100 or (first||last||town) ~ '[[:cntrl:]]' then raise exception 'Vorname, Nachname und Ortschaft bitte vollständig eingeben';$old$,
  $new$length(town) not between (case when coalesce(t.settings->>'game','Bierkopf')='Bierkopf' then 0 else 1 end) and 100 or (first||last||town) ~ '[[:cntrl:]]' then raise exception 'Vorname, Nachname und gegebenenfalls Ortschaft bitte vollständig eingeben';$new$),
 ('public.hh_table_capture(text,uuid,text,jsonb)'::regprocedure,
  $old$s.first_name||' '||s.last_name||' · '||s.locality$old$,
  $new$s.first_name||' '||s.last_name||case when s.locality<>'' then ' · '||s.locality else '' end$new$),
 ('public.hh_tournament_action(text,uuid,jsonb)'::regprocedure,
  $old$perform public.hh_require_tournament_profile();$old$,
  $new$perform public.hh_require_tournament_profile(case when p_action in('create','settings') then coalesce(p_body->'settings'->>'game','Bierkopf') when p_action in('round','undo','abort') then (select coalesce(a.settings->>'game','Bierkopf') from public.hh_tournaments a join public.hh_tournament_tables b on b.tournament_id=a.id where b.id=p_id) else (select coalesce(a.settings->>'game','Bierkopf') from public.hh_tournaments a where a.id=p_id) end);$new$),
 ('public.hh_tournament_action(text,uuid,jsonb)'::regprocedure,
  $old$ if p_action in('table','replace_table') then$old$,
  $new$ if p_action<>'detail' then perform public.hh_require_tournament_profile(coalesce(t.settings->>'game','Bierkopf'));end if;
 if p_action in('table','replace_table') then$new$),
 ('public.hh_tournament_action(text,uuid,jsonb)'::regprocedure,
  $old$  if exists(select 1 from public.hh_tournament_tables b where b.tournament_id=t.id and b.players&&roster$old$,
  $new$  if t.settings->>'game'='Schafkopf' and exists(select 1 from public.hh_tournament_guests g where g.id=any(roster) and trim(g.locality)='') then raise exception 'Bei Schafkopf muss der Wohnort jedes Gastes angegeben sein';end if;
  if exists(select 1 from public.hh_tournament_tables b where b.tournament_id=t.id and b.players&&roster$new$),
 ('public.hh_tournament_action(text,uuid,jsonb)'::regprocedure,
  $old$  if coalesce((t.settings->>'draw')::boolean,true) then$old$,
  $new$  if t.settings->>'game'='Schafkopf' and exists(select 1 from public.hh_tournament_tables b join public.hh_tournament_guests g on g.id=any(b.players) where b.tournament_id=t.id and trim(g.locality)='') then raise exception 'Bei Schafkopf muss der Wohnort jedes Gastes angegeben sein';end if;
  if coalesce((t.settings->>'draw')::boolean,true) then$new$),
 ('public.hh_tournament_table_state(uuid,bigint,text)'::regprocedure,
  $old$perform public.hh_require_tournament_profile();$old$,
  $new$perform public.hh_require_tournament_profile(coalesce(t.settings->>'game','Bierkopf'));$new$)
 ) changes(proc,old,new)
 loop
  select pg_get_functiondef(change.proc) into def;
  if (length(def)-length(replace(def,change.old,'')))/length(change.old)<>1 then
   raise exception 'V61: unerwartete RPC-Definition für %; Migration abgebrochen',change.proc;
  end if;
  execute replace(def,change.old,change.new);
 end loop;
end $patch$;
notify pgrst,'reload schema';
commit;
