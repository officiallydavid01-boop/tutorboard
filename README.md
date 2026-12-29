# TutorBoard

An online peer-tutoring space. A tutor makes a class and shares a join link. Students open the link, type a name, and wait in a lobby. The tutor starts the class when everyone is there. When the class goes live, everyone enters the classroom: the tutor shares camera, mic, and screen; students watch, raise a hand, and talk when invited. The class chat and the Study board stay in the room. On the Study board, the tutor and an invited student write with pen, text notes, and eraser. The tutor can open the saved board again from the dashboard after the class.

No account is needed for students.

## Stack

- Next.js 16 (App Router) + React 19 + Tailwind CSS v4
- Supabase for the database (Postgres), access rules (RLS), and Realtime
- LiveKit Cloud for the live classroom (camera, mic, screen share)

## Setup

1. Make a Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of `supabase/phase1.sql`, and run it. Then run `supabase/phase2.sql`, then `supabase/phase3.sql`. These make the `tb_` tables, the access rules, the student functions, the chat table, and the Study board. All three files are safe to run again.
3. Turn off **Confirm email** in **Authentication -> Sign In / Providers -> Email**, so tutors can log in right after sign-up.
4. Make a LiveKit Cloud project at [cloud.livekit.io](https://cloud.livekit.io). Copy the project URL from the project Overview, and make an API key under **Settings -> Keys**.
5. Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from **Project Settings -> API**
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` from your LiveKit project. Keep the secret on the server only.
6. Install and run:

```bash
npm install
npm run dev
```

Open https://tutorboard-one.vercel.app.

## Access model

- A tutor signs in with email and password, and can read and change only their own classes.
- A student has no account. They can only get class data by giving the join code, through `tb_lookup_session`, `tb_lobby_participants`, `tb_chat_messages`, and `tb_send_message`.
- Direct table reads by visitors return nothing. The chat table is readable only by the tutor of that class.
- Live room keys come from `/api/livekit/token`. It checks the tutor login or the student's join code and guest id. Students get a watch-only key. The tutor invites one student to talk at a time through `/api/livekit/invite`, which changes the permission in LiveKit on the server. Only the tutor can share a screen.
- To enter the classroom, the server needs the three `LIVEKIT_*` variables. Without them, the lobby still works and the classroom shows a setup message.
- The Study board is a list of small changes (`tb_board_ops`). The tutor writes directly; an invited student writes through `tb_board_apply`, which checks the join code, the guest id, and that the student is invited to talk. Students see the board through `tb_board_read`. Live strokes also travel inside the LiveKit room, and the board list is checked every 3 seconds as a fallback. The tutor can open a saved board again at `/dashboard/board/<session id>`.

## Deploy

The app runs on any host for Next.js. On Vercel, import the repo and add the same five variables: the two `NEXT_PUBLIC_SUPABASE_*` values and the three `LIVEKIT_*` values. Then deploy.
