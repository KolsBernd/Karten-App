begin;
-- Hiding a request is a reversible, per-account preference, never a response.
create or replace function public.hh_message_visibility(p_key text,p_hidden boolean) returns void language plpgsql security definer set search_path='' as $$
declare kind text:=split_part(p_key,':',1);message_id uuid;state text:=split_part(p_key,':',3);participant uuid;allowed boolean:=false;begin
 if auth.uid() is null then raise exception 'Bitte anmelden';end if;
 begin message_id:=split_part(p_key,':',2)::uuid;exception when others then raise exception 'Ungültige Nachricht';end;
 if kind='note' then select exists(select 1 from public.hh_notifications n where n.id=message_id and n.user_id=auth.uid() and n.kind in('new_room','friend_accepted','evening_cancelled','tournament_tout','new_user')) into allowed;
 elsif kind='friend' then select exists(select 1 from public.hh_friendships f where f.id=message_id and auth.uid() in(f.sender_id,f.receiver_id) and state in('pending','accepted','declined','cancelled','removed')) into allowed;
 elsif kind='join' then select exists(select 1 from public.hh_join_requests r where r.id=message_id and state in('pending','accepted','declined','cancelled') and(auth.uid()=r.user_id or exists(select 1 from public.hh_rooms room where room.id=r.room_id and room.created_by=auth.uid()))) into allowed;
 elsif kind='evening' then
  begin participant:=split_part(p_key,':',4)::uuid;exception when others then raise exception 'Ungültige Anfrage';end;
  select exists(select 1 from public.hh_evening_players p join public.hh_evenings e on e.id=p.evening_id where e.id=message_id and p.user_id=participant and auth.uid() in(p.user_id,e.created_by) and state in('pending','accepted','declined','cancelled','blocked')) into allowed;
 end if;
 if not allowed then raise exception 'Diese Nachricht gehört nicht zu deinem Konto';end if;
 if p_hidden then
  insert into public.hh_message_dismissals(user_id,message_key) values(auth.uid(),p_key) on conflict(user_id,message_key) do update set hidden_at=now();
  if kind='note' then update public.hh_push_jobs set status='cancelled' where notification_id=message_id and status='pending';
  elsif kind='friend' then update public.hh_push_jobs j set status='cancelled' from public.hh_notifications n where n.id=j.notification_id and n.user_id=auth.uid() and n.friendship_id=message_id and n.kind='friend_request' and j.status='pending';end if;
 else delete from public.hh_message_dismissals where user_id=auth.uid() and message_key=p_key;end if;
end$$;
-- Badge queries must count the same visible pending requests as the inbox.
do $$declare def text;begin
 select pg_get_functiondef('public.hh_badge_count_for(uuid)'::regprocedure) into def;
 if position('friend:' in def)=0 then
  if position('f.status=''pending''' in def)=0 or position('j.status=''pending''' in def)=0 or position('x.status=''pending''' in def)=0 then raise exception 'Badge-Abfrage unerwartet';end if;
  def:=replace(def,'f.status=''pending''','f.status=''pending'' and not exists(select 1 from public.hh_message_dismissals d where d.user_id=p_user and d.message_key=''friend:''||f.id::text||'':pending'')');
  def:=replace(def,'j.status=''pending''','j.status=''pending'' and not exists(select 1 from public.hh_message_dismissals d where d.user_id=p_user and d.message_key=''join:''||j.id::text||'':pending'')');
  def:=replace(def,'x.status=''pending''','x.status=''pending'' and not exists(select 1 from public.hh_message_dismissals d where d.user_id=p_user and d.message_key=''evening:''||x.evening_id::text||'':pending:''||x.user_id::text)');execute def;
 end if;
end$$;
-- A genuinely renewed request must reappear after an earlier dismissal.
create or replace function public.hh_request_dismissal_renewed() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.status='pending' and old.status is distinct from new.status then
  if tg_table_name='hh_friendships' then delete from public.hh_message_dismissals where message_key='friend:'||new.id::text||':pending';
  elsif tg_table_name='hh_join_requests' then delete from public.hh_message_dismissals where message_key='join:'||new.id::text||':pending';
  else delete from public.hh_message_dismissals where message_key='evening:'||new.evening_id::text||':pending:'||new.user_id::text;end if;
 end if;return new;
end$$;
drop trigger if exists hh_dismissal_renewed on public.hh_friendships;
create trigger hh_dismissal_renewed after update of status on public.hh_friendships for each row execute function public.hh_request_dismissal_renewed();
drop trigger if exists hh_dismissal_renewed on public.hh_join_requests;
create trigger hh_dismissal_renewed after update of status on public.hh_join_requests for each row execute function public.hh_request_dismissal_renewed();
drop trigger if exists hh_dismissal_renewed on public.hh_evening_players;
create trigger hh_dismissal_renewed after update of status on public.hh_evening_players for each row execute function public.hh_request_dismissal_renewed();
revoke all on function public.hh_request_dismissal_renewed() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
