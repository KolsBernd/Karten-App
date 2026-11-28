begin;
-- Grant the existing registered accounts, pinned to account IDs. Future accounts
-- are not silently included. Membership and confirmed-email checks remain intact.
insert into public.hh_euro_writers(user_id) select user_id from public.hh_profiles on conflict do nothing;
create or replace function public.hh_euro_defaults() returns jsonb language sql immutable set search_path='' as $$
 select jsonb_object_agg(k,jsonb_build_object('enabled',k<>'Ramsch','cents',c)) from(values
 ('King',20),('Wenz',20),('Geier',20),('Solo',20),('Sau',5),('Bagga',30),('Spitz',40),('Ramsch',10),('Kreuzspiel',5),('Bettel',15),('Bettel-Tout',22.5),('Schneider',5),('Durch',5),('Tout',null::int),('Light',null::int),('Jungfrau',null::int),('Legen',null::int)) x(k,c)
$$;
create or replace function public.hh_euro_config(cfg jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare k text;v jsonb;out jsonb:='{}';c numeric;begin
 if jsonb_typeof(cfg) is distinct from 'object' or exists(select 1 from jsonb_object_keys(cfg) x where not public.hh_euro_defaults() ? x) then raise exception 'Ungültige Euro-Einstellungen';end if;
 cfg:=cfg||jsonb_build_object('Bettel-Tout',coalesce(cfg->'Bettel-Tout',jsonb_build_object('enabled',true,'cents',(cfg->'Bettel'->>'cents')::numeric*1.5)));
 for k,v in select * from jsonb_each(public.hh_euro_defaults()) loop
  if jsonb_typeof(cfg->k) is distinct from 'object' or jsonb_typeof(cfg->k->'enabled') is distinct from 'boolean' then raise exception 'Spieloption fehlt: %',k;end if;
  if v->'cents'<>'null'::jsonb then
   if jsonb_typeof(cfg->k->'cents') is distinct from 'number' then raise exception 'Ungültiger Eurobetrag';end if;c:=(cfg->k->>'cents')::numeric;
   if (case when k='Bettel-Tout' then c*4<>trunc(c*4) else c<>trunc(c) end) or c<0 or c>100000 then raise exception 'Grundbetrag: 0 bis 1.000 Euro';end if;
  else c:=null;end if;
  out:=out||jsonb_build_object(k,jsonb_build_object('enabled',(cfg->k->>'enabled')::boolean,'cents',c));
 end loop;
 if (out->'Ramsch'->>'enabled')::boolean and (out->'Kreuzspiel'->>'enabled')::boolean then raise exception 'Ramsch und Kreuzspiel sind Alternativen';end if;
 if not exists(select 1 from jsonb_each(out) where key in('King','Wenz','Geier','Solo','Sau','Bagga','Spitz','Ramsch','Kreuzspiel','Bettel') and (value->>'enabled')::boolean) then raise exception 'Mindestens ein Spiel freigeben';end if;
 return out;
end$$;
create or replace function public.hh_euro_value(cfg jsonb,input jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare game text:=input->>'game';solo boolean;team boolean;result_used boolean;spikes text:='';spike int:=4;bonus bigint:=0;special numeric:=1;ann int;laid int;knock int:=0;seat int;partner int;won boolean;v numeric;balances bigint[]:=array[0::bigint,0,0,0];i int;j jsonb;canonical jsonb;begin
 if jsonb_typeof(input) is distinct from 'object' or game is null or game not in('King','Wenz','Geier','Solo','Sau','Bagga','Spitz','Ramsch','Kreuzspiel','Bettel') or coalesce((cfg->game->>'enabled')::boolean,false) is not true then raise exception 'Dieses Spiel ist nicht freigegeben';end if;
 solo:=game in('King','Wenz','Geier','Solo');team:=game in('Sau','Kreuzspiel');
 if jsonb_typeof(input->'tout') is distinct from 'boolean' or jsonb_typeof(input->'light') is distinct from 'boolean' or jsonb_typeof(input->'won') is distinct from 'boolean' then raise exception 'Ungültiger Spielausgang';end if;
 if (input->>'tout')::boolean and (input->>'light')::boolean then raise exception 'Tout und Light sind Alternativen';end if;
 if (input->>'tout')::boolean and(not (cfg->'Tout'->>'enabled')::boolean or not(solo or game in('Bagga','Bettel'))) then raise exception 'Tout ist hier nicht freigegeben';end if;
 if (input->>'light')::boolean and(not (cfg->'Light'->>'enabled')::boolean or not solo) then raise exception 'Light ist hier nicht freigegeben';end if;
 if solo and not(input->>'light')::boolean then
  if jsonb_typeof(input->'spikes') is distinct from 'array' or jsonb_array_length(input->'spikes')>4 or exists(select 1 from jsonb_array_elements_text(input->'spikes') x where x not in('A','B','C','D')) then raise exception 'Ungültige Spitzen';end if;
  select coalesce(string_agg(x,'' order by x),'') into spikes from(select distinct value x from jsonb_array_elements_text(input->'spikes')) a;
 end if;
 spike:=case spikes when 'AB' then 6 when 'ABC' then 7 when 'ABCD' then 8 when 'CD' then 7 when 'D' then 8 else 4 end;
 result_used:=game not in('Ramsch','Spitz','Bagga','Bettel') and not(input->>'tout')::boolean and not(input->>'light')::boolean;
 if result_used then
  if input->>'result' is null or input->>'result' not in('normal','schneider','durch') then raise exception 'Spielergebnis wählen';end if;
  if input->>'result'<>'normal' then if not(cfg->'Schneider'->>'enabled')::boolean then raise exception 'Schneider ist nicht freigegeben';end if;bonus:=(cfg->'Schneider'->>'cents')::bigint;end if;
  if input->>'result'='durch' then if not(cfg->'Durch'->>'enabled')::boolean then raise exception 'Durch ist nicht freigegeben';end if;bonus:=bonus+(cfg->'Durch'->>'cents')::bigint;end if;
 end if;
 ann:=public.hh_euro_int(input->'announcement',1,8);if ann not in(1,2,4,8) then raise exception 'Ungültige Ansage';end if;
 laid:=public.hh_euro_int(input->'laid',0,4);if laid>0 and not(cfg->'Legen'->>'enabled')::boolean then raise exception 'Legen ist nicht freigegeben';end if;
 if game='Ramsch' then knock:=public.hh_euro_int(coalesce(input->'knockers','0'),0,4);end if;
 if game='Bettel' and(input->>'tout')::boolean then
  if not coalesce((cfg->'Bettel-Tout'->>'enabled')::boolean,true) then raise exception 'Bettel-Tout ist nicht freigegeben';end if;
  v:=coalesce((cfg->'Bettel-Tout'->>'cents')::numeric,(cfg->'Bettel'->>'cents')::numeric*1.5)*4*ann*power(2,laid+knock);
 else
  if(input->>'tout')::boolean or(input->>'light')::boolean then special:=2;end if;
  v:=((cfg->game->>'cents')::bigint*spike+bonus*4)*special*ann*power(2,laid+knock);
 end if;
 if v<>trunc(v) or v<0 or v>1000000000000 then raise exception 'Spielwert zu groß';end if;
 seat:=public.hh_euro_int(input->'seat',0,3);won:=(input->>'won')::boolean;
 if team then partner:=public.hh_euro_int(input->'partner',0,3);if partner=seat or(game='Kreuzspiel' and partner<>(seat+2)%4) then raise exception 'Bitte das korrekte Zweierteam wählen';end if;end if;
 j:=case when game='Ramsch' and not won and(cfg->'Jungfrau'->>'enabled')::boolean then coalesce(input->'jungfrauen','[]') else '[]' end;
 if jsonb_typeof(j) is distinct from 'array' or jsonb_array_length(j)>3 then raise exception 'Ungültige Jungfrau-Auswahl';end if;
 for i in select public.hh_euro_int(value,0,3) from jsonb_array_elements(j) loop if i=seat then raise exception 'Der Ramsch-Verlierer kann keine Jungfrau sein';end if;end loop;
 if game='Ramsch' and not won then
  for i in 0..3 loop if i<>seat then balances[i+1]:=v*(case when j @> jsonb_build_array(i) then 2 else 1 end);balances[seat+1]:=balances[seat+1]-balances[i+1];end if;end loop;
 else
  for i in 0..3 loop balances[i+1]:=v*(case when not team and i=seat then 3 else 1 end)*(case when ((i=seat or(team and i=partner))=won) then 1 else -1 end);end loop;
 end if;
 canonical:=jsonb_build_object('game',game,'seat',seat,'partner',partner,'spikes',to_jsonb(case when spikes='' then array[]::text[] else regexp_split_to_array(spikes,'') end),'result',case when result_used then input->>'result' else 'normal' end,'tout',(input->>'tout')::boolean,'light',(input->>'light')::boolean,'won',won,'announcement',ann,'laid',laid,'knockers',knock,'jungfrauen',j);
 return jsonb_build_object('input',canonical,'quarters',v,'balances',to_jsonb(balances));
end$$;

-- Preserve the RPC permissions and logic; update its obsolete denial wording.
do $$declare def text;begin
 select pg_get_functiondef('public.hh_euro_room(text,uuid,bigint,uuid,jsonb)'::regprocedure) into def;
 execute replace(def,'Nur Kolsbernd und Yannik dürfen Euro-Ergebnisse bearbeiten','Dieses Konto darf keine Euro-Ergebnisse bearbeiten');
end$$;
notify pgrst,'reload schema';
commit;
select 'Euro-Tarife und bestehende Konten aktualisiert' as status;
