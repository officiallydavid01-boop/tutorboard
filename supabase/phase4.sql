-- TutorBoard — Phase 4 schema: class reminders (web push, and email fallback).
-- Safe to run again: it skips what exists and replaces functions.

-- Marks that the 30-minute reminder for a class was sent.
alter table public.tb_sessions
  add column if not exists reminded_at timestamptz;

-- ---------- Push subscriptions ----------

create table if not exists public.tb_push_subs (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  role text not null check (role in ('tutor', 'student')),
  user_id uuid references auth.users (id) on delete cascade,
  guest_id text,
  created_at timestamptz not null default now()
);

create index if not exists tb_push_subs_user_idx on public.tb_push_subs (user_id);
create index if not exists tb_push_subs_guest_idx on public.tb_push_subs (guest_id);

alter table public.tb_push_subs enable row level security;

-- No direct read or write. The reminder job reads this table with the service
-- role. People add and remove their own device through the functions below.

-- A tutor (signed in) or a student (join code + guest id) turns on reminders
-- for one class on this device.
create or replace function public.tb_save_push(
  p_code text,
  p_guest_id text,
  p_endpoint text,
  p_p256dh text,
  p_auth text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.tb_sessions;
  v_uid uuid := auth.uid();
  v_role text;
  v_guest text := btrim(coalesce(p_guest_id, ''));
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
  v_p256dh text := btrim(coalesce(p_p256dh, ''));
  v_auth text := btrim(coalesce(p_auth, ''));
  v_existing public.tb_push_subs;
begin
  if length(v_endpoint) < 12 or length(v_endpoint) > 700 or v_endpoint not like 'https://%' then
    raise exception 'That reminder device is not valid.';
  end if;
  if length(v_p256dh) < 20 or length(v_p256dh) > 200 or length(v_auth) < 8 or length(v_auth) > 100 then
    raise exception 'That reminder device is not valid.';
  end if;

  select * into v_session from public.tb_sessions
   where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    raise exception 'Class not found. Check the join link.';
  end if;
  if v_session.status = 'ended' then
    raise exception 'This class has ended.';
  end if;

  if v_uid is not null and v_uid = v_session.tutor_id then
    v_role := 'tutor';
  else
    if not exists (
      select 1 from public.tb_participants p
      where p.session_id = v_session.id and p.guest_id = v_guest
    ) then
      raise exception 'Join the class first.';
    end if;
    v_role := 'student';
  end if;

  select * into v_existing from public.tb_push_subs where endpoint = v_endpoint;
  if found then
    if v_role = 'tutor' and v_existing.user_id is distinct from v_uid then
      raise exception 'This device is already set up for someone else.';
    end if;
    if v_role = 'student' and (v_existing.user_id is not null or v_existing.guest_id is distinct from v_guest) then
      raise exception 'This device is already set up for someone else.';
    end if;
    update public.tb_push_subs
       set p256dh = v_p256dh, auth = v_auth, created_at = now()
     where endpoint = v_endpoint;
  else
    insert into public.tb_push_subs (endpoint, p256dh, auth, role, user_id, guest_id)
    values (
      v_endpoint,
      v_p256dh,
      v_auth,
      v_role,
      case when v_role = 'tutor' then v_uid else null end,
      case when v_role = 'student' then v_guest else null end
    );
  end if;

  return true;
end;
$$;

-- Turns reminders off for this device.
create or replace function public.tb_remove_push(p_code text, p_guest_id text, p_endpoint text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.tb_sessions;
  v_uid uuid := auth.uid();
  v_guest text := btrim(coalesce(p_guest_id, ''));
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
begin
  select * into v_session from public.tb_sessions
   where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    return false;
  end if;

  if v_uid is not null and v_uid = v_session.tutor_id then
    delete from public.tb_push_subs
     where endpoint = v_endpoint and user_id = v_uid and role = 'tutor';
  else
    delete from public.tb_push_subs p
     using public.tb_participants tp
     where p.endpoint = v_endpoint
       and p.role = 'student'
       and p.guest_id = tp.guest_id
       and tp.session_id = v_session.id
       and tp.guest_id = v_guest;
  end if;

  return true;
end;
$$;

revoke all on function public.tb_save_push(text, text, text, text, text) from public;
revoke all on function public.tb_remove_push(text, text, text) from public;

grant execute on function public.tb_save_push(text, text, text, text, text) to anon, authenticated;
grant execute on function public.tb_remove_push(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
