# TutorBoard

An online peer-tutoring space. A tutor makes a class and shares a join link. Students open the link, type a name, and wait in a lobby. The tutor starts the class when everyone is there. When the class goes live, everyone enters the classroom: the tutor shares camera, mic, and screen; students watch, raise a hand, and talk when invited. The class chat and the Study board stay in the room. On the Study board, the tutor and an invited student write with pen, text notes, and eraser. The tutor can open the saved board again from the dashboard after the class.

TutorBoard can be installed on a phone or a laptop from the browser (Add to Home Screen). In the lobby of a scheduled class, the tutor and students can press “Remind me 30 minutes before”. A schedule runs every 15 minutes and sends a web push to the devices that turned reminders on. If the tutor has no device set up, the tutor gets an email instead (when email is configured).

No account is needed for students.

## Stack

- Next.js 16 (App Router) + React 19 + Tailwind CSS v4
- Supabase for the database (Postgres), access rules (RLS), and Realtime
- LiveKit Cloud for the live classroom (camera, mic, screen share)

## Setup

1. Make a Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of `supabase/phase1.sql`, and run it. Then run `supabase/phase2.sql`, `supabase/phase3.sql`, and `supabase/phase4.sql`. These make the `tb_` tables, the access rules, the student functions, the chat table, the Study board, and the reminder table. All four files are safe to run again.
3. Turn off **Confirm email** in **Authentication -> Sign In / Providers -> Email**, so tutors can log in right after sign-up.
4. Make a LiveKit Cloud project at [cloud.livekit.io](https://cloud.livekit.io). Copy the project URL from the project Overview, and make an API key under **Settings -> Keys**.
5. Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from **Project Settings -> API**
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` from your LiveKit project. Keep the secret on the server only.
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` for reminders. Make a VAPID key pair with a VAPID key generator page (for example progressier.com/vapid-key-generator). Copies the pair twice: the public key goes to the browser, the private key stays on the server.
   - `CRON_SECRET`: any random text of 16 or more characters. Vercel sends it with each schedule run.
   - `SUPABASE_SERVICE_ROLE_KEY` from **Project Settings -> API keys** (the secret key). Server only. The reminder job uses it to read classes and devices.
   - Optional email fallback: `BREVO_API_KEY` and `REMINDER_FROM_EMAIL` (a sender email verified in [Brevo](https://www.brevo.com)). Without them, reminders are web push only.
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
- Reminder devices live in `tb_push_subs`. Nobody can read that table from the browser. A tutor or a student adds or removes their own device through `tb_save_push` and `tb_remove_push`, which check the login (tutor) or the join code and guest id (student).
- `/api/cron/reminders` is the reminder job. It needs `Authorization: Bearer <CRON_SECRET>`, claims each class once (`tb_sessions.reminded_at`), and sends a web push to the tutor's devices and to students who joined the lobby. If the tutor has no device, it sends the tutor an email through Brevo.

## Reminder schedule

`vercel.json` has one static schedule (`class-reminders`) that calls `/api/cron/reminders` every 15 minutes. On the Vercel Hobby plan, Vercel Schedules (beta) run at most every 15 minutes, with a jitter window of 1 to 15 minutes. The job reminds any scheduled class that starts within the next 35 minutes, so the reminder arrives roughly 15 to 35 minutes before the class. Each class is reminded once. Set `CRON_SECRET` in Vercel; Vercel sends it as the `Authorization` header for the schedule call. You can also call the route by hand with the same header to test it.

## Deploy

The app runs on any host for Next.js. On Vercel, import the repo and add the variables from `.env.example`: the two `NEXT_PUBLIC_SUPABASE_*` values, the three `LIVEKIT_*` values, and the reminder values (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and the optional Brevo pair). Then deploy. The schedule in `vercel.json` starts with the deployment.
