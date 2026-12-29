-- TutorBoard — Phase 3 schema: Study board and who may draw.
-- Safe to run again: it skips what exists and replaces functions.
-- The board is kept as a list of small changes (ops): add a stroke, remove
-- strokes, or clear the board. Everyone in the live class gets the same list,
-- so a student who joins late sees all writing that is already on the board.

-- ---------- Who is invited to talk (and draw) ----------

alter table public.tb_participants
  add column if not exists speaker boolean not null default false;

-- The tutor route calls this when a student is invited to talk, or sent back
-- to watch-only. Only the tutor of that class can call it.
create or replace function public.tb_set_speaker(p_code text, p_guest_id text, p_speaker boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.tb_sessions;
begin
  select * into v_session from public.tb_sessions
   where join_code = upper(btrim(coalesce(p_code, '')));
  if not found or v_session.tutor_id is distinct from auth.uid() then
    raise exception 'Only the tutor of this class can do that.';
  end if;

  if coalesce(p_speaker, false) then
    update public.tb_participants set speaker = false
     where session_id = v_session.id and speaker;
  end if;

  update public.tb_participants set speaker = coalesce(p_speaker, false)
   where session_id = v_session.id and guest_id = btrim(coalesce(p_guest_id, ''));

  return true;
end;
$$;

-- ---------- Board changes ----------

create table if not exists public.tb_board_ops (
  id bigserial primary key,
  session_id uuid not null references public.tb_sessions (id) on delete cascade,
  op jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists tb_board_ops_session_idx on public.tb_board_ops (session_id, id);

alter table public.tb_board_ops enable row level security;

-- The tutor reads and writes the board of their own classes directly.
drop policy if exists tb_board_ops_tutor_select on public.tb_board_ops;
create policy tb_board_ops_tutor_select on public.tb_board_ops
  for select to authenticated using (
    exists (select 1 from public.tb_sessions s where s.id = session_id and s.tutor_id = auth.uid())
  );

drop policy if exists tb_board_ops_tutor_insert on public.tb_board_ops;
create policy tb_board_ops_tutor_insert on public.tb_board_ops
  for insert to authenticated with check (
    exists (select 1 from public.tb_sessions s where s.id = session_id and s.tutor_id = auth.uid())
  );

-- Guests cannot read tb_board_ops directly. They get changes by join code.
create or replace function public.tb_board_read(p_code text, p_after bigint default 0)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('id', b.id, 'op', b.op) order by b.id),
    '[]'::jsonb
  )
  from (
    select o.id, o.op
    from public.tb_board_ops o
    join public.tb_sessions s on s.id = o.session_id
    where s.join_code = upper(btrim(coalesce(p_code, '')))
      and o.id > greatest(coalesce(p_after, 0), 0)
    order by o.id
    limit 5000
  ) b;
$$;

-- A student invited to talk may add strokes, and remove only their own strokes.
-- The joiner code and guest id must match a seat in the class.
create or replace function public.tb_board_apply(p_code text, p_guest_id text, p_op jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.tb_sessions;
  v_participant public.tb_participants;
  v_type text := coalesce(p_op->>'type', '');
  v_guest text := btrim(coalesce(p_guest_id, ''));
  v_identity text := 'guest_' || btrim(coalesce(p_guest_id, ''));
  v_stroke jsonb;
  v_stroke_id text;
  v_kind text;
  v_text text;
  v_width numeric;
  v_x numeric;
  v_y numeric;
  v_points jsonb;
  v_id text;
  v_op jsonb;
  v_new_id bigint;
  v_name text;
begin
  select * into v_session from public.tb_sessions
   where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    raise exception 'Class not found. Check the join link.';
  end if;
  if v_session.status = 'ended' then
    raise exception 'This class has ended.';
  end if;

  select * into v_participant from public.tb_participants
   where session_id = v_session.id and guest_id = v_guest;
  if not found then
    raise exception 'Join the class first.';
  end if;
  if not coalesce(v_participant.speaker, false) then
    raise exception 'Only a student invited to talk can draw.';
  end if;

  if v_type = 'add' then
    v_stroke := p_op->'stroke';
    if v_stroke is null or jsonb_typeof(v_stroke) <> 'object' then
      raise exception 'Invalid board stroke.';
    end if;
    v_stroke_id := left(btrim(coalesce(v_stroke->>'id', '')), 60);
    if length(v_stroke_id) < 8 then
      raise exception 'Invalid board stroke.';
    end if;
    if coalesce(v_stroke->>'authorId', '') <> v_identity then
      raise exception 'Invalid board stroke.';
    end if;
    v_kind := coalesce(v_stroke->>'kind', '');
    if v_kind not in ('pen', 'text') then
      raise exception 'Invalid board stroke.';
    end if;
    if jsonb_typeof(coalesce(v_stroke->'points', '[]'::jsonb)) <> 'array' then
      raise exception 'Invalid board stroke.';
    end if;
    if jsonb_array_length(coalesce(v_stroke->'points', '[]'::jsonb)) > 2000 then
      raise exception 'That stroke is too long.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(coalesce(v_stroke->'points', '[]'::jsonb)) as pt
      where jsonb_typeof(pt) <> 'array' or jsonb_array_length(pt) < 2
         or jsonb_typeof(pt->0) <> 'number' or jsonb_typeof(pt->1) <> 'number'
    ) then
      raise exception 'Invalid board stroke.';
    end if;
    v_points := coalesce((
      select jsonb_agg(jsonb_build_array(
        greatest(0, least(1600, round((pt->>0)::numeric))),
        greatest(0, least(1000, round((pt->>1)::numeric)))
      ))
      from jsonb_array_elements(coalesce(v_stroke->'points', '[]'::jsonb)) as pt
    ), '[]'::jsonb);

    v_text := left(coalesce(v_stroke->>'text', ''), 200);
    if v_kind = 'text' and length(btrim(v_text)) = 0 then
      raise exception 'Write something in the note first.';
    end if;

    v_width := case when (v_stroke->>'width') ~ '^[0-9]{1,3}(\.[0-9]+)?$'
      then (v_stroke->>'width')::numeric else 8 end;
    v_width := greatest(1, least(80, v_width));
    v_x := case when (v_stroke->>'x') ~ '^-?[0-9]{1,5}(\.[0-9]+)?$'
      then (v_stroke->>'x')::numeric else 0 end;
    v_x := greatest(0, least(1580, v_x));
    v_y := case when (v_stroke->>'y') ~ '^-?[0-9]{1,5}(\.[0-9]+)?$'
      then (v_stroke->>'y')::numeric else 0 end;
    v_y := greatest(0, least(980, v_y));

    v_name := left(coalesce(nullif(btrim(v_stroke->>'authorName'), ''), v_participant.name), 40);

    v_op := jsonb_build_object(
      'type', 'add',
      'stroke', jsonb_build_object(
        'id', v_stroke_id,
        'kind', v_kind,
        'author', 'student',
        'authorId', v_identity,
        'authorName', v_name,
        'color', case when (v_stroke->>'color') ~ '^#[0-9a-fA-F]{3,8}$'
          then v_stroke->>'color' else '#1d2a24' end,
        'width', v_width,
        'points', v_points,
        'text', v_text,
        'x', v_x,
        'y', v_y
      )
    );
  elsif v_type = 'remove' then
    if jsonb_typeof(coalesce(p_op->'ids', 'null'::jsonb)) <> 'array' then
      raise exception 'Invalid board change.';
    end if;
    if jsonb_array_length(p_op->'ids') = 0 or jsonb_array_length(p_op->'ids') > 100 then
      raise exception 'Invalid board change.';
    end if;
    for v_id in select jsonb_array_elements_text(p_op->'ids') loop
      if not exists (
        select 1 from public.tb_board_ops o
        where o.session_id = v_session.id
          and o.op->>'type' = 'add'
          and o.op->'stroke'->>'id' = v_id
          and o.op->'stroke'->>'authorId' = v_identity
      ) then
        raise exception 'You can only erase your own writing.';
      end if;
    end loop;
    v_op := jsonb_build_object(
      'type', 'remove',
      'ids', p_op->'ids',
      'author', 'student',
      'authorId', v_identity
    );
  else
    raise exception 'Invalid board change.';
  end if;

  insert into public.tb_board_ops (session_id, op) values (v_session.id, v_op)
  returning id into v_new_id;
  return v_new_id;
end;
$$;

revoke all on function public.tb_set_speaker(text, text, boolean) from public;
revoke all on function public.tb_board_read(text, bigint) from public;
revoke all on function public.tb_board_apply(text, text, jsonb) from public;

grant execute on function public.tb_set_speaker(text, text, boolean) to authenticated;
grant execute on function public.tb_board_read(text, bigint) to anon, authenticated;
grant execute on function public.tb_board_apply(text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
