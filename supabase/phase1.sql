-- TutorBoard — Phase 1 schema.
-- Tables use the tb_ prefix. Safe to run again: it skips what exists.
-- Students have no account, so nothing is readable without the join code.

create extension if not exists pgcrypto;

-- ---------- Tables ----------

create table if not exists public.tb_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.tb_sessions (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references auth.users (id) on delete cascade,
  subject text not null,
  title text not null default '',
  starts_at timestamptz not null,
  join_code text not null unique,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended')),
  created_at timestamptz not null default now()
);

create table if not exists public.tb_participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.tb_sessions (id) on delete cascade,
  guest_id text not null,
  name text not null,
  joined_at timestamptz not null default now(),
  unique (session_id, guest_id)
);

create index if not exists tb_sessions_tutor_idx on public.tb_sessions (tutor_id);
create index if not exists tb_participants_session_idx on public.tb_participants (session_id);

-- ---------- Row level security ----------

alter table public.tb_profiles enable row level security;
alter table public.tb_sessions enable row level security;
alter table public.tb_participants enable row level security;

-- Profiles: a tutor reads and writes only their own row.
drop policy if exists tb_profiles_select_own on public.tb_profiles;
create policy tb_profiles_select_own on public.tb_profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists tb_profiles_insert_own on public.tb_profiles;
create policy tb_profiles_insert_own on public.tb_profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists tb_profiles_update_own on public.tb_profiles;
create policy tb_profiles_update_own on public.tb_profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Sessions: a tutor manages only their own sessions.
drop policy if exists tb_sessions_tutor_all on public.tb_sessions;
create policy tb_sessions_tutor_all on public.tb_sessions
  for all to authenticated using (tutor_id = auth.uid()) with check (tutor_id = auth.uid());

-- Guests cannot read these tables directly.
-- They only get data through the functions below, which need the join code.
drop policy if exists tb_sessions_guest_read on public.tb_sessions;
drop policy if exists tb_participants_read_all on public.tb_participants;

-- Participants: a tutor can read the lobby of their own sessions.
drop policy if exists tb_participants_tutor_select on public.tb_participants;
create policy tb_participants_tutor_select on public.tb_participants
  for select to authenticated using (
    exists (select 1 from public.tb_sessions s where s.id = session_id and s.tutor_id = auth.uid())
  );

-- Participants: a tutor can remove people from their own sessions.
drop policy if exists tb_participants_tutor_delete on public.tb_participants;
create policy tb_participants_tutor_delete on public.tb_participants
  for delete to authenticated using (
    exists (select 1 from public.tb_sessions s where s.id = session_id and s.tutor_id = auth.uid())
  );

-- ---------- Functions students call without an account ----------

create or replace function public.tb_lookup_session(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.tb_sessions;
  v_tutor_name text;
begin
  select * into v_session from public.tb_sessions where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    return null;
  end if;
  select display_name into v_tutor_name from public.tb_profiles where id = v_session.tutor_id;
  return jsonb_build_object(
    'session_id', v_session.id,
    'subject', v_session.subject,
    'title', v_session.title,
    'starts_at', v_session.starts_at,
    'status', v_session.status,
    'tutor_id', v_session.tutor_id,
    'tutor_name', coalesce(nullif(btrim(v_tutor_name), ''), 'Your tutor')
  );
end;
$$;

create or replace function public.tb_join_lobby(p_code text, p_guest_id text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.tb_sessions;
  v_name text := left(btrim(coalesce(p_name, '')), 40);
  v_participant_id uuid;
  v_tutor_name text;
begin
  if length(v_name) < 2 then
    raise exception 'Please enter your name (at least 2 letters).';
  end if;
  if length(btrim(coalesce(p_guest_id, ''))) < 6 then
    raise exception 'Missing guest id.';
  end if;

  select * into v_session from public.tb_sessions where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    raise exception 'Class not found. Check the join link.';
  end if;
  if v_session.status = 'ended' then
    raise exception 'This class has ended.';
  end if;

  insert into public.tb_participants (session_id, guest_id, name)
  values (v_session.id, p_guest_id, v_name)
  on conflict (session_id, guest_id) do update set name = excluded.name
  returning id into v_participant_id;

  select display_name into v_tutor_name from public.tb_profiles where id = v_session.tutor_id;

  return jsonb_build_object(
    'session_id', v_session.id,
    'subject', v_session.subject,
    'title', v_session.title,
    'starts_at', v_session.starts_at,
    'status', v_session.status,
    'tutor_id', v_session.tutor_id,
    'tutor_name', coalesce(nullif(btrim(v_tutor_name), ''), 'Your tutor'),
    'participant_id', v_participant_id
  );
end;
$$;

-- Lobby list for one class. Needs the join code. Does not return guest ids.
create or replace function public.tb_lobby_participants(p_code text, p_guest_id text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'joined_at', p.joined_at,
        'is_you', (p_guest_id is not null and p.guest_id = p_guest_id)
      )
      order by p.joined_at
    ),
    '[]'::jsonb
  )
  from public.tb_participants p
  join public.tb_sessions s on s.id = p.session_id
  where s.join_code = upper(btrim(coalesce(p_code, '')));
$$;

create or replace function public.tb_leave_lobby(p_session_id uuid, p_guest_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.tb_participants
  where session_id = p_session_id and guest_id = p_guest_id;
end;
$$;

revoke all on function public.tb_lookup_session(text) from public;
revoke all on function public.tb_join_lobby(text, text, text) from public;
revoke all on function public.tb_lobby_participants(text, text) from public;
revoke all on function public.tb_leave_lobby(uuid, text) from public;

grant execute on function public.tb_lookup_session(text) to anon, authenticated;
grant execute on function public.tb_join_lobby(text, text, text) to anon, authenticated;
grant execute on function public.tb_lobby_participants(text, text) to anon, authenticated;
grant execute on function public.tb_leave_lobby(uuid, text) to anon, authenticated;

-- ---------- Live updates (Supabase Realtime) ----------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tb_participants'
  ) then
    alter publication supabase_realtime add table public.tb_participants;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tb_sessions'
  ) then
    alter publication supabase_realtime add table public.tb_sessions;
  end if;
end;
$$;

notify pgrst, 'reload schema';
