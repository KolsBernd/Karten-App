-- Disposable synthetic PostgreSQL fixture. No real tournament/profile records.
-- Exact catalog definitions for the seven RPCs under test, with minimal tables
-- and stubs ONLY for unrelated score application/balancing/logo checks.
create schema auth;
create schema extensions;
create extension pgcrypto with schema extensions;
create role anon;
create role authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.hh_account_details(user_id uuid primary key,first_name text not null,last_name text not null,locality text not null,gender text not null);
create table public.hh_profiles(user_id uuid primary key,username text,display_username text,avatar text);
create table public.hh_tournaments(id uuid primary key default gen_random_uuid(),created_by uuid not null,title text not null,status text default 'draft',stage int default 1,settings jsonb not null,created_at timestamptz default now(),finished_at timestamptz);
create table public.hh_tournament_tables(id uuid primary key default gen_random_uuid(),tournament_id uuid not null,stage int not null,table_no int not null,players uuid[] not null,scores int[] default array[0,0],rounds jsonb default '[]',games jsonb default '[]',done boolean default false,revision bigint default 0,round_started_at timestamptz,table_started_at timestamptz);
create table public.hh_tournament_numbers(tournament_id uuid,player_id uuid,start_no int,primary key(tournament_id,player_id));
create table public.hh_tournament_guests(id uuid primary key default gen_random_uuid(),first_name text not null check(char_length(trim(first_name)) between 1 and 60),last_name text not null check(char_length(trim(last_name)) between 1 and 60),locality text not null,created_by uuid not null,deleted_at timestamptz, constraint hh_tournament_guests_locality_check check(char_length(trim(locality)) between 1 and 100));
alter table public.hh_tournament_guests enable row level security;
create table public.hh_table_capture_links(table_id uuid primary key,token_hash text not null,expires_at timestamptz not null,claim_count int default 0);
create table public.hh_table_capture_sessions(id uuid primary key default gen_random_uuid(),table_id uuid not null,token_hash text unique not null,link_hash text not null,first_name text not null,last_name text not null,locality text not null,calls int default 0,rate_start timestamptz default now());
alter table public.hh_table_capture_sessions enable row level security;
create table public.test_capture_actor(actor text,p_action text);
create function public.hh_tournament_can_create() returns boolean language sql stable as $$select auth.uid()='00000000-0000-0000-0000-000000000001'::uuid$$;
create function public.hh_tournament_logo_valid(text) returns boolean language sql immutable as $$select true$$;
create function public.hh_tournament_balance(uuid[]) returns uuid[] language sql immutable as $$select $1$$;
create function public.hh_table_apply(uuid,bigint,text,jsonb,uuid,text) returns void language sql as $$insert into public.test_capture_actor(actor,p_action) values($6,$3)$$;
CREATE OR REPLACE FUNCTION public.hh_tournament_profile_ready()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if auth.uid() is null then raise exception 'Bitte anmelden';end if;
 return exists(select 1 from public.hh_account_details where user_id=auth.uid() and trim(first_name)<>'' and trim(last_name)<>'' and trim(locality)<>'' and gender in('female','male','diverse'));
end$function$
;

CREATE OR REPLACE FUNCTION public.hh_require_tournament_profile()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if not public.hh_tournament_profile_ready() then raise exception 'TURNIER_PROFIL: Bitte Nachname, Ortschaft und Geschlecht im Profil ergänzen.';end if;
end$function$
;

CREATE OR REPLACE FUNCTION public.hh_tournament_guest(p_action text, p_id uuid DEFAULT NULL::uuid, p_body jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare result jsonb;begin
 if not public.hh_tournament_can_create() then raise exception 'Nur die Turnierverwaltung';end if;
 if p_action='create' then
  insert into public.hh_tournament_guests(first_name,last_name,locality,created_by) values(trim(p_body->>'first'),trim(p_body->>'last'),trim(p_body->>'locality'),auth.uid()) returning to_jsonb(hh_tournament_guests) into result;return result;
 elsif p_action='delete' then
  perform pg_advisory_xact_lock(73190219);
  if not exists(select 1 from public.hh_tournament_guests where id=p_id and created_by=auth.uid() and deleted_at is null) then raise exception 'Gast nicht verfügbar';end if;
  perform 1 from public.hh_tournaments t where exists(select 1 from public.hh_tournament_tables b where b.tournament_id=t.id and p_id=any(b.players)) order by t.id for update;
  if exists(select 1 from public.hh_tournament_tables b join public.hh_tournaments t on t.id=b.tournament_id where p_id=any(b.players) and t.status='running') then raise exception 'Gast ist noch einem laufenden Turnier zugeteilt. Bitte zuerst das Turnier abschließen.';end if;
  update public.hh_tournament_tables b set players=array_replace(b.players,p_id,null::uuid),revision=revision+1 from public.hh_tournaments t where t.id=b.tournament_id and t.status='draft' and p_id=any(b.players);
  if exists(select 1 from public.hh_tournament_tables where p_id=any(players)) then update public.hh_tournament_guests set deleted_at=now() where id=p_id;
  else delete from public.hh_tournament_guests where id=p_id;end if;
  return '{}'::jsonb;
 elsif p_action='list' then select coalesce(jsonb_agg(jsonb_build_object('id',id,'first',first_name,'last',last_name,'locality',locality) order by first_name,last_name),'[]') into result from public.hh_tournament_guests where created_by=auth.uid() and deleted_at is null;return result;
 else raise exception 'Unbekannte Gastaktion';end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.hh_table_capture_state(p_table uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare b public.hh_tournament_tables;t public.hh_tournaments;people jsonb;begin
 select * into b from public.hh_tournament_tables where id=p_table;select * into t from public.hh_tournaments where id=b.tournament_id;
 select jsonb_agg(jsonb_build_object('name',coalesce(nullif(trim(d.first_name||' '||d.last_name),''),p.display_username,p.username,g.first_name||' '||g.last_name,'Spieler'),'photo',p.avatar) order by n) into people from unnest(b.players) with ordinality a(uid,n) left join public.hh_profiles p on p.user_id=a.uid left join public.hh_account_details d on d.user_id=p.user_id left join public.hh_tournament_guests g on g.id=a.uid;
 return jsonb_build_object('tournament_logo',t.settings->'logo','game',coalesce(t.settings->>'game','Bierkopf'),'table_id',b.id,'schaf_scores',to_jsonb(b.scores),'schaf_games',b.games,'allowed_games',t.settings->'variants','capture_colors',coalesce((t.settings->>'capture_colors')::boolean,false),'title','Turnier '||t.title||' · Tisch '||b.table_no,'stage',b.stage,'target',(t.settings->>'target')::int,'revision',b.revision,'scores',to_jsonb(b.scores),'rounds',b.rounds,'games',jsonb_array_length(b.games),'done',b.done,'people',people,'started_at',coalesce(b.table_started_at,t.created_at));
end$function$
;

CREATE OR REPLACE FUNCTION public.hh_table_capture(p_action text, p_table uuid, p_secret text, p_body jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare b public.hh_tournament_tables;t public.hh_tournaments;l public.hh_table_capture_links;s public.hh_table_capture_sessions;secret text;h text;first text;last text;town text;begin
 if p_secret is null or p_secret!~'^[a-f0-9]{64}$' or p_action not in('claim','state','round','undo') then raise exception 'Erfassungszugang nicht verfügbar';end if;
 select * into b from public.hh_tournament_tables where id=p_table;if not found then raise exception 'Erfassungszugang nicht verfügbar';end if;
 -- Same lock order as registered entry and tournament transitions.
 select * into t from public.hh_tournaments where id=b.tournament_id for update;
 select * into l from public.hh_table_capture_links where table_id=b.id for update;
 if not found or l.expires_at<=now() or t.status<>'running' or b.stage<>t.stage or b.done then raise exception 'Diese Turnierrunde ist nicht mehr zur Erfassung freigegeben';end if;
 h:=encode(extensions.digest(p_secret,'sha256'),'hex');
 if p_action='claim' then
  if l.token_hash<>h or l.claim_count>=20 then raise exception 'Erfassungscode nicht verfügbar. Bitte den Turnierersteller fragen';end if;
  first:=trim(p_body->>'first');last:=trim(p_body->>'last');town:=trim(p_body->>'locality');
  if coalesce(length(first),0) not between 1 and 60 or coalesce(length(last),0) not between 1 and 60 or coalesce(length(town),0) not between 1 and 100 or (first||last||town) ~ '[[:cntrl:]]' then raise exception 'Vorname, Nachname und Ortschaft bitte vollständig eingeben';end if;
  secret:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.hh_table_capture_sessions(table_id,token_hash,link_hash,first_name,last_name,locality) values(b.id,encode(extensions.digest(secret,'sha256'),'hex'),h,first,last,town);
  update public.hh_table_capture_links set claim_count=claim_count+1 where table_id=b.id;
  return jsonb_build_object('session',secret,'state',public.hh_table_capture_state(b.id));
 end if;
 select * into s from public.hh_table_capture_sessions where table_id=b.id and token_hash=h and link_hash=l.token_hash for update;
 if not found then raise exception 'Erfassungszugang nicht verfügbar';end if;
 if s.rate_start<now()-interval '1 minute' then s.calls:=0;s.rate_start:=now();end if;
 if s.calls>=90 then raise exception 'Bitte kurz warten';end if;
 update public.hh_table_capture_sessions set calls=s.calls+1,rate_start=s.rate_start where id=s.id;
 if p_action in('round','undo') then
  perform public.hh_table_apply(b.id,(p_body->>'revision')::bigint,p_action,p_body,null,s.first_name||' '||s.last_name||' · '||s.locality);
 end if;
 return public.hh_table_capture_state(b.id);
end$function$
;

CREATE OR REPLACE FUNCTION public.hh_tournament_table_state(p_table uuid, p_revision bigint DEFAULT NULL::bigint, p_member_stamp text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare b public.hh_tournament_tables;t public.hh_tournaments;ps jsonb;gs jsonb;payload jsonb;member_stamp text;tour_stamp text;team_names jsonb;begin
 select * into b from public.hh_tournament_tables where id=p_table;
 if not found or auth.uid() is null then raise exception 'Tisch nicht verfügbar';end if;
 select * into t from public.hh_tournaments where id=b.tournament_id;
 if not(auth.uid()=any(b.players) or t.created_by=auth.uid()) then raise exception 'Nur zugeteilte Tischteilnehmer oder der Turnierersteller können diesen Tisch öffnen';end if;

 perform public.hh_require_tournament_profile();
 select jsonb_agg(jsonb_build_object('id',n,'name',coalesce(nullif(trim(d.first_name||' '||d.last_name),''),p.display_username,p.username,g.first_name||' '||g.last_name,'Spieler'),'photo',p.avatar,'authUserId',p.user_id,'guest',p.user_id is null,'full_name',coalesce(nullif(trim(d.first_name||' '||d.last_name),''),p.display_username,p.username,g.first_name||' '||g.last_name,'Spieler'),'first_name',coalesce(d.first_name,g.first_name),'last_name',coalesce(d.last_name,g.last_name),'start_no',(select start_no from public.hh_tournament_numbers where tournament_id=t.id and player_id=a.uid)) order by n) into ps from unnest(b.players) with ordinality a(uid,n) left join public.hh_profiles p on p.user_id=a.uid left join public.hh_tournament_guests g on g.id=a.uid left join public.hh_account_details d on d.user_id=p.user_id;
 if t.settings->>'game'='Schafkopf' then
 member_stamp:=md5(ps::text||coalesce(t.settings->>'logo',''));select md5(string_agg(id::text||':'||revision::text,',' order by id)) into tour_stamp from public.hh_tournament_tables where tournament_id=t.id;
 if b.revision=p_revision and member_stamp=p_member_stamp then return jsonb_build_object('unchanged',true,'revision',b.revision,'member_stamp',member_stamp,'tour_stamp',tour_stamp,'current_stage',t.stage,'status',t.status,'done',b.done,'is_creator',t.created_by=auth.uid());end if;
 return jsonb_build_object('tournament_logo',t.settings->'logo','game','Schafkopf','people',ps,'schaf_scores',to_jsonb(b.scores),'schaf_games',b.games,'allowed_games',t.settings->'variants','capture_colors',coalesce((t.settings->>'capture_colors')::boolean,false),'table_id',b.id,'tournament_id',t.id,'title','Turnier '||t.title||' · Tisch '||b.table_no,'table_no',b.table_no,'stage',b.stage,'current_stage',t.stage,'status',t.status,'done',b.done,'created_at',t.created_at,'started_at',coalesce(b.table_started_at,t.created_at),'is_creator',t.created_by=auth.uid(),'target',(t.settings->>'target')::int,'revision',b.revision,'member_stamp',member_stamp,'tour_stamp',tour_stamp,'players',to_jsonb(b.players),'payload',jsonb_build_object('sessions',jsonb_build_array(jsonb_build_object('current',jsonb_build_object('rounds','[]'::jsonb)))));
 end if;
 select jsonb_build_array((ps->0->>'full_name')||' & '||(ps->1->>'full_name'),(ps->2->>'full_name')||' & '||(ps->3->>'full_name')) into team_names;
 member_stamp:=md5(ps::text||coalesce(t.settings->>'logo',''));select md5(string_agg(id::text||':'||revision::text,',' order by id)) into tour_stamp from public.hh_tournament_tables where tournament_id=t.id;
 if b.revision=p_revision and member_stamp=p_member_stamp then return jsonb_build_object('unchanged',true,'revision',b.revision,'member_stamp',member_stamp,'tour_stamp',tour_stamp,'current_stage',t.stage,'status',t.status,'done',b.done,'is_creator',t.created_by=auth.uid(),'started_at',coalesce(b.table_started_at,t.created_at));end if;
 select coalesce(jsonb_agg(value||jsonb_build_object('gameType','Bierkopf','teams',team_names,'members','[[1,2],[3,4]]'::jsonb,'rounds',(select coalesce(jsonb_agg(r||jsonb_build_object('teams',team_names)),'[]') from jsonb_array_elements(value->'rounds') r)) order by ordinality),'[]') into gs from jsonb_array_elements(b.games) with ordinality;
 payload:=jsonb_build_object('people',ps,'sessions',jsonb_build_array(jsonb_build_object('id',b.stage,'date',t.created_at,'gameType','Bierkopf','nextGameType','Bierkopf','teams',team_names,'members','[[1,2],[3,4]]'::jsonb,'games',gs,'current',jsonb_build_object('scores',to_jsonb(b.scores),'rounds',(select coalesce(jsonb_agg(r||jsonb_build_object('teams',team_names)),'[]') from jsonb_array_elements(b.rounds) r),'closed',b.done),'dismissed',false)));
 return jsonb_build_object('tournament_logo',t.settings->'logo','member_stamp',member_stamp,'tour_stamp',tour_stamp,'table_id',b.id,'tournament_id',t.id,'title','Turnier '||t.title||' · Tisch '||b.table_no,'table_no',b.table_no,'stage',b.stage,'current_stage',t.stage,'status',t.status,'done',b.done,'created_at',t.created_at,'started_at',coalesce(b.table_started_at,t.created_at),'is_creator',t.created_by=auth.uid(),'target',(t.settings->>'target')::int,'revision',b.revision,'players',to_jsonb(b.players),'payload',payload);
end $function$
;

CREATE OR REPLACE FUNCTION public.hh_tournament_action(p_action text, p_id uuid DEFAULT NULL::uuid, p_body jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
<<turnier>>
declare t public.hh_tournaments;tb public.hh_tournament_tables;r jsonb;uid uuid:=auth.uid();boss boolean;roster uuid[];all_ids uuid[];next_ids uuid[];ids uuid[];v uuid;gn int;side int;base int;mult int;points int;win int;need int;stages int;idx int;n int;offset_n int;lim int;result jsonb;settings jsonb;games jsonb;
begin
 if uid is null then raise exception 'Bitte anmelden';end if;if p_action not in('list','detail','directory') then perform public.hh_require_tournament_profile();end if;boss:=public.hh_tournament_can_create();
 if p_action in('table','replace_table','start','next_stage','finish','cancel') then perform pg_advisory_xact_lock(73190219);end if;
 if p_action='list' then
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'created_by',a.created_by,'title',a.title,'status',a.status,'created_at',a.created_at,'stage',a.stage,'settings',a.settings,'tables',(select count(*) from public.hh_tournament_tables b where b.tournament_id=a.id and b.stage=a.stage),'done',(select count(*) from public.hh_tournament_tables b where b.tournament_id=a.id and b.stage=a.stage and b.done)) order by a.created_at desc),'[]') into result from public.hh_tournaments a where a.status in('finished','cancelled') or a.created_by=uid or exists(select 1 from public.hh_tournament_tables b where b.tournament_id=a.id and uid=any(b.players));return result;
 end if;
 if p_action='directory' then
  if not boss then raise exception 'Nur Turnierverwaltung';end if;
  select coalesce(jsonb_agg(to_jsonb(q)),'[]') into result from(select p.user_id,coalesce(nullif(trim(d.first_name||' '||d.last_name),''),p.display_username,p.username) username,p.avatar,false as guest,coalesce(d.locality,'') as locality,coalesce(nullif(trim(d.first_name||' '||d.last_name),''),p.display_username,p.username) full_name,d.first_name,d.last_name from public.hh_profiles p left join public.hh_account_details d on d.user_id=p.user_id where (p.username||' '||coalesce(d.first_name,'')||' '||coalesce(d.last_name,'')) ilike '%'||left(coalesce(p_body->>'search',''),60)||'%' union all select id,first_name||' '||last_name,null,true,locality,first_name||' '||last_name,first_name,last_name from public.hh_tournament_guests where created_by=uid and deleted_at is null and (first_name||' '||last_name||' '||locality) ilike '%'||left(coalesce(p_body->>'search',''),60)||'%' order by username limit 100 offset greatest(0,least(100000,coalesce((p_body->>'offset')::int,0)))) q;return result;
 end if;
 if p_action in('create','settings') then
  if not boss then raise exception 'Nur freigeschaltete Turnierersteller dürfen Turniere erstellen';end if;
  settings:=p_body->'settings';if not public.hh_tournament_logo_valid(settings->>'logo') then raise exception 'Ungültiges Turnierlogo';end if;if settings ? 'capture_colors' and jsonb_typeof(settings->'capture_colors') is distinct from 'boolean' then raise exception 'Ungültige Farberfassung';end if;
  if coalesce(settings->>'game',coalesce(p_body->'settings'->>'game','Bierkopf')) not in('Bierkopf','Schafkopf') then raise exception 'Unbekanntes Turnierspiel';end if;
  if settings->>'game'='Schafkopf' then
   if jsonb_typeof(settings->'variants') is distinct from 'array' or jsonb_array_length(settings->'variants')=0 or not exists(select 1 from jsonb_array_elements_text(settings->'variants') variant_option where variant_option in('King','Solo','Wenz','Geier','Kreuzspiel','Sau')) or exists(select 1 from jsonb_array_elements_text(settings->'variants') variant_option where variant_option not in('King','Solo','Wenz','Geier','Kreuzspiel','Sau','Tout')) then raise exception 'Bitte gültige Spielmöglichkeiten wählen';end if;
  end if;
  if coalesce(settings->>'mode','') not in('fixed','firstto') or coalesce(settings->>'rotation','') not in('none','players') or coalesce(settings->>'ranking','') not in('wins_points','full','wins') then raise exception 'Ungültige Turniereinstellungen';end if;
  need:=(settings->>'target')::int;stages:=(settings->>'stages')::int;
  if need is null or stages is null or need not between 1 and (case when settings->>'game'='Schafkopf' then 50 else 30 end) or stages not between 1 and (case when settings->>'game'='Schafkopf' then 50 else 10 end) then raise exception 'Schafkopf: 1–50 Partien und Runden; Bierkopf: 1–30 Partien, 1–10 Runden';end if;
  settings:=settings||jsonb_build_object('mode','fixed','ranking','wins_points','game',coalesce(p_body->'settings'->>'game','Bierkopf'));
  if p_action='settings' then
   select * into t from public.hh_tournaments where id=p_id for update;
   if not found or t.created_by<>uid or t.status<>'draft' then raise exception 'Einstellungen sind nach Turnierstart festgelegt';end if;
   if not(settings ? 'logo') then settings:=settings||jsonb_build_object('logo',t.settings->'logo');end if;
   update public.hh_tournaments set title=trim(p_body->>'title'),settings=turnier.settings where id=p_id;update public.hh_tournament_tables set scores=case when settings->>'game'='Schafkopf' then array[0,0,0,0] else array[0,0] end,revision=revision+1 where tournament_id=p_id;return jsonb_build_object('id',p_id);
  end if;
  insert into public.hh_tournaments(title,created_by,settings) values(trim(p_body->>'title'),uid,settings) returning id into v;return jsonb_build_object('id',v);
 end if;
 if p_action in('round','undo','abort') then
  select * into tb from public.hh_tournament_tables where id=p_id;
  if not found then raise exception 'Tisch nicht gefunden';end if;
  p_id:=tb.tournament_id;
 end if;
 -- Parent lock serializes simultaneous last-table finishes and stage transitions.
 select * into t from public.hh_tournaments where id=p_id for update;
 if not found or not((p_action='detail' and t.status in('finished','cancelled')) or t.created_by=uid or exists(select 1 from public.hh_tournament_tables where tournament_id=p_id and uid=any(players))) then raise exception 'Kein Zugriff auf dieses Turnier';end if;
 if p_action in('table','replace_table') then
  if t.created_by<>uid or t.status<>'draft' then raise exception 'Tische nur vor Turnierbeginn anlegen';end if;
  select array_agg(value::uuid order by ordinality) into roster from jsonb_array_elements_text(p_body->'players') with ordinality;
  if cardinality(roster) is distinct from 4 or (select count(distinct x) from unnest(roster) x)<>4 or (select count(*) from (select user_id as id from public.hh_profiles union all select id from public.hh_tournament_guests where created_by=uid and deleted_at is null) q where id=any(roster))<>4 then raise exception 'Vier verschiedene Spieler oder Gäste auswählen';end if;
  if exists(select 1 from public.hh_tournament_tables b where b.tournament_id=t.id and b.players&&roster and (p_action='table' or b.id is distinct from (p_body->>'table_id')::uuid)) then raise exception 'Ein Spieler ist bereits einem Tisch zugeteilt';end if;
  select coalesce(max(start_no),0) into gn from public.hh_tournament_numbers where tournament_id=t.id;foreach v in array roster loop if not exists(select 1 from public.hh_tournament_numbers where tournament_id=t.id and player_id=v) then gn:=gn+1;insert into public.hh_tournament_numbers values(t.id,v,gn);end if;end loop;
  if p_action='replace_table' then
   update public.hh_tournament_tables set players=roster where id=(p_body->>'table_id')::uuid and tournament_id=t.id and stage=1;
   if not found then raise exception 'Tisch nicht gefunden';end if;
  else
  select coalesce(max(table_no),0)+1 into n from public.hh_tournament_tables where tournament_id=t.id;
  insert into public.hh_tournament_tables(tournament_id,stage,table_no,players,scores) values(t.id,1,n,roster,case when t.settings->>'game'='Schafkopf' then array[0,0,0,0] else array[0,0] end);
  end if;
 elsif p_action='start' then
  if t.created_by<>uid or t.status<>'draft' then raise exception 'Nur Verwaltung kann ein vorbereitetes Turnier starten';end if;
  if not exists(select 1 from public.hh_tournament_tables where tournament_id=t.id) then raise exception 'Bitte mindestens einen Tisch anlegen';end if;
  if exists(select 1 from public.hh_tournament_tables where tournament_id=t.id and (array_position(players,null) is not null or cardinality(players)<>4 or (select count(*) from(select user_id as id from public.hh_profiles union all select id from public.hh_tournament_guests where created_by=uid and deleted_at is null) valid where valid.id=any(players))<>4)) then raise exception 'Bitte freie Plätze an allen Tischen zuerst neu besetzen';end if;
  if coalesce((t.settings->>'draw')::boolean,true) then
   select array_agg(x order by random()) into all_ids from public.hh_tournament_tables b cross join lateral unnest(b.players) x where b.tournament_id=t.id and b.stage=1;
   all_ids:=public.hh_tournament_balance(all_ids);idx:=1;for tb in select * from public.hh_tournament_tables where tournament_id=t.id and stage=1 order by table_no loop
    update public.hh_tournament_tables set players=all_ids[idx:idx+3] where id=tb.id;idx:=idx+4;
   end loop;
  end if;
  if exists(select 1 from public.hh_tournament_tables b where tournament_id=t.id and not exists(select 1 from public.hh_profiles where user_id=any(b.players))) then raise exception 'Jeder Tisch benötigt mindestens einen registrierten Mitspieler';end if;
  update public.hh_tournament_tables set round_started_at=now(),table_started_at=now() where tournament_id=t.id and stage=t.stage;
  update public.hh_tournaments set status='running' where id=t.id;
 elsif p_action in('round','undo','abort') then
  if not(uid=any(tb.players) or t.created_by=uid) then raise exception 'Nur Teilnehmer dieses Tisches';end if;
  if p_action='abort' and t.created_by<>uid then raise exception 'Nur der Turnierersteller darf eine Partie abbrechen';end if;
  perform public.hh_table_apply(tb.id,(p_body->>'revision')::bigint,p_action,p_body,uid,(select coalesce(nullif(trim(d.first_name||' '||d.last_name),''),p.display_username,p.username) from public.hh_profiles p left join public.hh_account_details d on d.user_id=p.user_id where p.user_id=uid));
 elsif p_action in('next_stage','finish','cancel') then
  if t.created_by<>uid then raise exception 'Nur der Turnierersteller darf diese Aktion ausführen';end if;
  if t.status not in('draft','running') then raise exception 'Dieses Turnier ist bereits archiviert';end if;
  if p_action='cancel' then
   update public.hh_tournaments set status='cancelled',finished_at=now() where id=t.id;
  else
   if t.status<>'running' or not exists(select 1 from public.hh_tournament_tables where tournament_id=t.id and stage=t.stage) or exists(select 1 from public.hh_tournament_tables where tournament_id=t.id and stage=t.stage and not done) then raise exception 'Zuerst müssen alle Tische die Partien dieser Runde beenden';end if;
   if p_action='finish' then
    if t.stage<(t.settings->>'stages')::int then raise exception 'Es sind noch weitere Turnierrunden vorgesehen';end if;
    update public.hh_tournaments set status='finished',finished_at=now() where id=t.id;
   else
    if t.stage>=(t.settings->>'stages')::int then raise exception 'Alle Runden gespielt. Bitte das Turnier beenden';end if;
    select array_agg(x order by random()) into next_ids from public.hh_tournament_tables b cross join lateral unnest(b.players) x where b.tournament_id=t.id and b.stage=t.stage;
    next_ids:=public.hh_tournament_balance(next_ids);n:=cardinality(next_ids);
    for idx in 1..n by 4 loop insert into public.hh_tournament_tables(tournament_id,stage,table_no,players,scores) values(t.id,t.stage+1,(idx-1)/4+1,next_ids[idx:idx+3],case when t.settings->>'game'='Schafkopf' then array[0,0,0,0] else array[0,0] end);end loop;
    update public.hh_tournaments set stage=stage+1 where id=t.id;
   end if;
  end if;
 elsif p_action<>'detail' then raise exception 'Unbekannte Turnieraktion';end if;
 select * into t from public.hh_tournaments where id=t.id;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'stage',b.stage,'table_no',b.table_no,'players',to_jsonb(b.players),'games',case when uid=any(b.players) or t.created_by=uid then b.games else (select coalesce(jsonb_agg(g-'rounds'),'[]') from jsonb_array_elements(b.games) g) end,'scores',to_jsonb(b.scores),'rounds',case when uid=any(b.players) or t.created_by=uid then b.rounds else '[]'::jsonb end,'done',b.done,'revision',b.revision) order by b.stage,b.table_no),'[]') into result from public.hh_tournament_tables b where b.tournament_id=t.id ;
 -- Ranking input includes only reduced results, never other tables' round/actor data.
 select coalesce(jsonb_agg(jsonb_build_object('players',to_jsonb(b.players),'games',(select coalesce(jsonb_agg((g.value-'rounds')||jsonb_build_object('suit',g.value->'rounds'->0->'suit')),'[]') from jsonb_array_elements(b.games) g))),'[]') into games from public.hh_tournament_tables b where b.tournament_id=t.id;
 select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('locality',case when t.created_by=uid then coalesce((select d.locality from public.hh_account_details d where d.user_id=p.user_id),(select g.locality from public.hh_tournament_guests g where g.id=p.user_id),'') else null end,'start_no',(select start_no from public.hh_tournament_numbers where tournament_id=t.id and player_id=p.user_id))),'[]') into r from(select p.user_id,p.username,p.avatar,false as guest,coalesce(nullif(trim(d.first_name||' '||d.last_name),''),p.display_username,p.username) as full_name,d.first_name,d.last_name from public.hh_profiles p left join public.hh_account_details d on d.user_id=p.user_id union all select id,first_name||' '||last_name,null,true,first_name||' '||last_name,first_name,last_name from public.hh_tournament_guests) p where exists(select 1 from public.hh_tournament_tables b where b.tournament_id=t.id and p.user_id=any(b.players));
 return jsonb_build_object('id',t.id,'title',t.title,'status',t.status,'stage',t.stage,'settings',t.settings,'created_at',t.created_at,'finished_at',t.finished_at,'tables',result,'results',games,'people',r,'admin',t.created_by=uid,'ready',not exists(select 1 from public.hh_tournament_tables where tournament_id=t.id and stage=t.stage and not done),'created_by',t.created_by);
end $function$
;

-- Exact migration under test; all pre-existing functions are above.
\i 54-bierkopf-wohnort-und-turnier.sql

do $test$
declare owner uuid:='00000000-0000-0000-0000-000000000001';p2 uuid:='00000000-0000-0000-0000-000000000002';p3 uuid:='00000000-0000-0000-0000-000000000003';other uuid:='00000000-0000-0000-0000-000000000004';bier uuid:='10000000-0000-0000-0000-000000000001';schaf uuid:='10000000-0000-0000-0000-000000000002';foreign_t uuid:='10000000-0000-0000-0000-000000000003';btable uuid;stable uuid;guest uuid;r jsonb;secret text; token text:=repeat('a',64);
begin
 insert into auth.users values(owner),(p2),(p3),(other);
 insert into public.hh_profiles values(owner,'owner','Owner',null),(p2,'p2','P2',null),(p3,'p3','P3',null),(other,'other','Other',null);
 insert into public.hh_account_details values(owner,'Test','Owner','','female'),(p2,'Test','P2','','male'),(p3,'Test','P3','Ort','diverse'),(other,'Other','User','Ort','female');
 perform set_config('request.jwt.claim.sub',owner::text,false);
 assert not public.hh_tournament_profile_ready(),'Legacy strict helper weakened';
 assert public.hh_tournament_profile_ready('Bierkopf'),'Bierkopf profile must accept blank';
 assert not public.hh_tournament_profile_ready('Schafkopf'),'Schafkopf profile loosened';
 insert into public.hh_tournaments(id,created_by,title,settings) values(bier,owner,'Test Bierkopf','{"game":"Bierkopf","target":3,"stages":1,"draw":false}'),(schaf,owner,'Test Schafkopf','{"game":"Schafkopf","target":16,"stages":1,"draw":false}'),(foreign_t,other,'Foreign','{"game":"Bierkopf","target":3,"stages":1}');
 r:=public.hh_tournament_guest('create',bier,'{"first":"Test","last":"Gast","locality":""}');guest:=(r->>'id')::uuid;
 assert r->>'locality'='','Blank Bierkopf guest did not persist';
 begin perform public.hh_tournament_guest('create',schaf,'{"first":"Test","last":"Gast","locality":""}');raise exception 'Schafkopf guest blank accepted';exception when others then if sqlerrm='Schafkopf guest blank accepted' then raise;end if;end;
 begin perform public.hh_tournament_guest('create',null,'{"first":"Test","last":"Gast","locality":""}');raise exception 'Legacy guest blank accepted';exception when others then if sqlerrm='Legacy guest blank accepted' then raise;end if;end;
 begin perform public.hh_tournament_guest('create',foreign_t,'{"first":"Test","last":"Gast","locality":""}');raise exception 'Foreign tournament used for guest';exception when others then if sqlerrm='Foreign tournament used for guest' then raise;end if;end;
 perform public.hh_tournament_action('table',bier,jsonb_build_object('players',jsonb_build_array(owner,p2,p3,guest)));
 select id into btable from public.hh_tournament_tables where tournament_id=bier;
 perform public.hh_tournament_action('start',bier);
 assert (select status='running' from public.hh_tournaments where id=bier);
 perform public.hh_tournament_table_state(btable);
 -- Other mode still needs locality, including existing blank guest draft migration case.
 begin perform public.hh_tournament_action('table',schaf,jsonb_build_object('players',jsonb_build_array(owner,p2,p3,guest)));raise exception 'Schafkopf owner blank accepted';exception when others then if sqlerrm='Schafkopf owner blank accepted' then raise;end if;end;
 update public.hh_account_details set locality='Ort' where user_id=owner;
 begin perform public.hh_tournament_action('table',schaf,jsonb_build_object('players',jsonb_build_array(owner,p2,p3,guest)));raise exception 'Schafkopf blank guest assigned';exception when others then if sqlerrm='Schafkopf blank guest assigned' then raise;end if;end;
 insert into public.hh_tournament_tables(tournament_id,stage,table_no,players,scores) values(schaf,1,1,array[owner,p2,p3,guest],array[0,0,0,0]) returning id into stable;
 begin perform public.hh_tournament_action('start',schaf);raise exception 'Schafkopf start with blank guest';exception when others then if sqlerrm='Schafkopf start with blank guest' then raise;end if;end;
 -- Synthetic table switched to running only to exercise actual locked QR claim.
 update public.hh_tournaments set status='running' where id=schaf;
 perform set_config('request.jwt.claim.sub',p2::text,false);
 perform public.hh_tournament_table_state(btable);
 begin perform public.hh_tournament_table_state(stable);raise exception 'Schafkopf reader blank accepted';exception when others then if sqlerrm='Schafkopf reader blank accepted' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','',false);
 insert into public.hh_table_capture_links(table_id,token_hash,expires_at) values(btable,encode(extensions.digest(token,'sha256'),'hex'),now()+interval '1 hour'),(stable,encode(extensions.digest(token,'sha256'),'hex'),now()+interval '1 hour');
 r:=public.hh_table_capture('claim',btable,token,'{"first":"Test","last":"QR","locality":""}');secret:=r->>'session';assert length(secret)=64;
 assert exists(select 1 from public.hh_table_capture_sessions where table_id=btable and locality='');
 perform public.hh_table_capture('round',btable,secret,'{"revision":0}');assert exists(select 1 from public.test_capture_actor where actor='Test QR' and p_action='round');
 begin perform public.hh_table_capture('claim',stable,token,'{"first":"Test","last":"QR","locality":"","spiel":"Bierkopf"}');raise exception 'Forged Schafkopf QR blank accepted';exception when others then if sqlerrm='Forged Schafkopf QR blank accepted' then raise;end if;end;
 r:=public.hh_table_capture('claim',stable,token,'{"first":"Test","last":"QR","locality":"Ort"}');assert length(r->>'session')=64;
 assert not has_table_privilege('authenticated','public.hh_tournament_guests','INSERT');
 assert not has_function_privilege('anon','public.hh_tournament_profile_ready(text)','execute');
 assert has_function_privilege('authenticated','public.hh_tournament_profile_ready(text)','execute');
 raise notice 'V61 actual catalog guest, profile, tournament, table and tokenized capture RPCs pass synthetic positive/negative scenarios';
end $test$;
