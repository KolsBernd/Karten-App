// Run with the separately authorized STAGING function definitions (schema only):
// PGLITE_MODULE=/tmp/schnauz-pglite/node_modules/@electric-sql/pglite/dist/index.js \
// STAGING_SCHEMA_JSON=/tmp/schnauz-pglite/stage-schema.json node tests/schnauz-abort-stage-schema-pglite.mjs
// JSON [{p:"signature",ddl:"CREATE OR REPLACE FUNCTION ..."}]. No production data.
// All tables, identities, rows, and auth session are synthetic, local and ephemeral;
// the copied validator and writer function definitions are exact staged V62 code.
import fs from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
if(!process.env.STAGING_SCHEMA_JSON)throw Error('Provide approved staging schema-only JSON');
const db=new PGlite();
const read=p=>fs.readFileSync(process.cwd()+'/'+p,'utf8');
const schema=JSON.parse(fs.readFileSync(process.env.STAGING_SCHEMA_JSON,'utf8'));
await db.exec(`
create role anon;create role authenticated;create role service_role;
create schema auth;create schema extensions;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
-- The only pgcrypto function used by these exact staged routines is digest(text,'sha256').
-- PostgreSQL's native SHA-256 on UTF-8 bytes is identical in this disposable local fixture.
create function extensions.digest(t text,a text) returns bytea language plpgsql immutable strict as $$begin if a<>'sha256' then raise exception 'Unsupported fixture hash';end if; return sha256(convert_to(t,'UTF8'));end$$;
create table public.hh_rooms(id uuid primary key,created_by uuid,created_at timestamptz not null default now(),ended_at timestamptz);
create table public.hh_members(room_id uuid,user_id uuid,primary key(room_id,user_id));
create table public.hh_profiles(user_id uuid primary key,username text,display_username text);
create table public.hh_username_claims(username text);
create table public.hh_states(room_id uuid primary key,payload jsonb,revision bigint,changed_by uuid,updated_at timestamptz default now());
create table public.hh_audit(room_id uuid,actor uuid,revision bigint,action text,previous_payload jsonb,new_payload jsonb);
`);
const names=['hh_round_key','hh_score_identity','hh_rule_int','hh_rule_roster','hh_rule_progress','hh_rule_no_replay','hh_rule_schnauz','hh_krawallo_points_v56','hh_krawallo_points','hh_schaf_awards','hh_rule_extra_v40','hh_rule_extra','hh_rule_team','hh_rule_solo','hh_validate_room_rules_v42','hh_validate_room_rules','hh_is_member','hh_is_room_owner','hh_name_is_registered','hh_stamp_round_tree','hh_prepare_room_payload','hh_canonical_archive_dates','hh_dealer_validate','hh_dealer_guard','hh_update_state'];
for(const name of names){const row=schema.find(x=>x.p.replace(/^public\./,'').split('(')[0]===name);if(!row?.ddl)throw Error('Missing staged function '+name);await db.exec(row.ddl+';')}
const {rows:[baseline]}=await db.query("select md5(pg_get_functiondef('public.hh_validate_room_rules_v42(jsonb,jsonb,boolean)'::regprocedure)) as md5");
console.log('Exact staged validator local PostgreSQL MD5:',baseline.md5);
const test=read('tests/schnauz-abort-v63.sql');
const prelude=test.slice(test.indexOf('do $test$'),test.indexOf(' if not public.hh_is_schnauz_abort(after_state,before_state,0)'));
await db.exec(prelude+`
 rejected:=false;begin perform public.hh_validate_room_rules(after_state,before_state,false);exception when others then rejected:=true;end;
 if not rejected then raise exception 'Old installed validator unexpectedly accepted reset';end if;
 end $test$;`);
console.log('PASS old staged validator rejects atomic multi-round reset.');
await db.exec(read('56-schnauz-abbruch.sql'));
await db.exec(test);
console.log('PASS migration and full exact staged validator, positive and seven invalid transitions.');
// Synthetic member/owner/stranger identities. Test existing exact writer with role,
// canonicalization, revision check, history and actual exact staged dealer trigger.
await db.exec(`
revoke execute on function public.hh_update_state(uuid,bigint,jsonb) from public,anon;
grant execute on function public.hh_update_state(uuid,bigint,jsonb) to authenticated;
grant usage on schema public,auth to authenticated,anon;
create trigger fixture_dealer_guard before insert or update on public.hh_states for each row execute function public.hh_dealer_guard();
insert into public.hh_rooms(id,created_by) values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
insert into public.hh_members values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
insert into public.hh_profiles values('00000000-0000-0000-0000-000000000001','fixture-owner','Fixture Owner'),('00000000-0000-0000-0000-000000000002','fixture-member','Fixture Member'),('00000000-0000-0000-0000-000000000003','fixture-stranger','Fixture Stranger');
`);
await db.exec(prelude+`
 -- Known metadata must be preserved through the exact payload canonicalizer.
 before_state:=public.hh_stamp_round_tree(before_state,'{}'::jsonb,'00000000-0000-0000-0000-000000000001','Fixture Owner',now());
 after_state:=jsonb_set(before_state,'{sessions,0,extraGames,Schnauz}',base||jsonb_build_object('id',124,'dealerRotationV1','[{"at":0,"after":"","player":2,"seats":[1,2,3]}]'::jsonb));
 insert into public.hh_states(room_id,payload,revision) values('10000000-0000-0000-0000-000000000001',before_state,7);
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
 rejected:=false;begin perform public.hh_update_state('10000000-0000-0000-0000-000000000001',7,after_state);exception when others then rejected:=true;if sqlerrm not like '%Kein Mitglied%' then raise;end if;end;
 if not rejected then raise exception 'Stranger writer accepted';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 rejected:=false;begin perform public.hh_update_state('10000000-0000-0000-0000-000000000001',6,after_state);exception when others then rejected:=true;if sqlerrm not like '%KONFLIKT%' then raise;end if;end;
 if not rejected then raise exception 'Stale writer accepted';end if;
 rejected:=false;begin perform public.hh_update_state('10000000-0000-0000-0000-000000000001',7,jsonb_set(after_state,'{sessions,0,extraHistory}','[]'));exception when others then rejected:=true;end;
 if not rejected then raise exception 'Writer removed completed history';end if;
 if public.hh_update_state('10000000-0000-0000-0000-000000000001',7,after_state)<>8 then raise exception 'Writer did not commit exactly one revision';end if;
 if (select payload from public.hh_states where room_id='10000000-0000-0000-0000-000000000001') is distinct from after_state then raise exception 'Committed payload differs';end if;
 if (select count(*) from public.hh_audit)<>1 then raise exception 'Expected one audit record';end if;
 if has_function_privilege('anon','public.hh_update_state(uuid,bigint,jsonb)','EXECUTE') then raise exception 'Anonymous writer permission';end if;
 if not has_function_privilege('authenticated','public.hh_update_state(uuid,bigint,jsonb)','EXECUTE') then raise exception 'Authenticated writer permission missing';end if;
 if has_function_privilege('authenticated','public.hh_is_schnauz_abort(jsonb,jsonb,integer)','EXECUTE') then raise exception 'Helper permission unexpectedly public';end if;
 end $test$;`);
console.log('PASS exact staged writer: outsider rejected, stale revision rejected, completed history immutable, authorized member abort exactly one revision/audit; full stamped payload + current dealer preserved.');
await db.close();
