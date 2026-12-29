-- TutorBoard — Phase 2 schema: live classroom chat and guest checks.
-- Safe to run again: it replaces functions and skips what exists.
-- Students have no account. They read and write only through these functions,
-- which need the join code and their guest id.

-- ---------- Check a student seat (used by the LiveKit token route) ----------

create or replace function public.tb_verify_participant(p_code text, p_guest_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'session_id', s.id,
    'status', s.status,
    'name', p.name
  )
  from public.tb_participants p
  join public.tb_sessions s on s.id = p.session_id
  where s.join_code = upper(btrim(coalesce(p_code, '')))
    and p.guest_id = btrim(coalesce(p_guest_id, ''))
  limit 1;
$$;

-- ---------- Chat messages ----------

create table if not exists public.tb_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.tb_sessions (id) on delete cascade,
  role text not null check (role in ('tutor', 'student')),
  sender_name text not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists tb_messages_session_idx on public.tb_messages (session_id, created_at);

alter table public.tb_messages enable row level security;

-- The tutor reads and writes messages of their own classes directly.
drop policy if exists tb_messages_tutor_select on public.tb_messages;
create policy tb_messages_tutor_select on public.tb_messages
  for select to authenticated using (
    exists (select 1 from public.tb_sessions s where s.id = session_id and s.tutor_id = auth.uid())
  );

drop policy if exists tb_messages_tutor_insert on public.tb_messages;
create policy tb_messages_tutor_insert on public.tb_messages
  for insert to authenticated with check (
    role = 'tutor'
    and exists (select 1 from public.tb_sessions s where s.id = session_id and s.tutor_id = auth.uid())
  );

-- Guests cannot read tb_messages directly. They get a page of messages by join code.
create or replace function public.tb_chat_messages(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with recent as (
    select m.id, m.role, m.sender_name, m.body, m.created_at
    from public.tb_messages m
    join public.tb_sessions s on s.id = m.session_id
    where s.join_code = upper(btrim(coalesce(p_code, '')))
    order by m.created_at desc
    limit 200
  )
  select coalesce(
    jsonb_agg(to_jsonb(recent) order by recent.created_at),
    '[]'::jsonb
  )
  from recent;
$$;

-- Guests send a message with the join code and their guest id.
create or replace function public.tb_send_message(p_code text, p_guest_id text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.tb_sessions;
  v_participant public.tb_participants;
  v_body text := left(btrim(coalesce(p_body, '')), 1000);
  v_row public.tb_messages;
begin
  if length(v_body) = 0 then
    raise exception 'Write a message first.';
  end if;

  select * into v_session from public.tb_sessions where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    raise exception 'Class not found. Check the join link.';
  end if;
  if v_session.status = 'ended' then
    raise exception 'This class has ended.';
  end if;

  select * into v_participant
  from public.tb_participants
  where session_id = v_session.id and guest_id = btrim(coalesce(p_guest_id, ''));
  if not found then
    raise exception 'Join the class first.';
  end if;

  insert into public.tb_messages (session_id, role, sender_name, body)
  values (v_session.id, 'student', v_participant.name, v_body)
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'role', v_row.role,
    'sender_name', v_row.sender_name,
    'body', v_row.body,
    'created_at', v_row.created_at
  );
end;
$$;

revoke all on function public.tb_verify_participant(text, text) from public;
revoke all on function public.tb_chat_messages(text) from public;
revoke all on function public.tb_send_message(text, text, text) from public;

grant execute on function public.tb_verify_participant(text, text) to anon, authenticated;
grant execute on function public.tb_chat_messages(text) to anon, authenticated;
grant execute on function public.tb_send_message(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
