# TutorBoard

An online peer-tutoring space. A tutor makes a class and shares a join link. Students open the link, type a name, and wait in a lobby. The tutor starts the class when everyone is there.

No account is needed for students.

## Stack

- Next.js 16 (App Router) + React 19 + Tailwind CSS v4
- Supabase for the database (Postgres), access rules (RLS), and Realtime

## Setup

1. Make a Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of `supabase/phase1.sql`, and run it. This makes the `tb_` tables, the access rules, and the student functions.
3. Turn off **Confirm email** in **Authentication -> Sign In / Providers -> Email**, so tutors can log in right after sign-up.
4. Copy `.env.example` to `.env.local` and fill in the two values from **Project Settings -> API**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
5. Install and run:

```bash
npm install
npm run dev
```

Open http://localhost:3003.

## Access model

- A tutor signs in with email and password, and can read and change only their own classes.
- A student has no account. They can only get class data by giving the join code, through `tb_lookup_session` and `tb_lobby_participants`.
- Direct table reads by visitors return nothing.

## Deploy

The app runs on any host for Next.js. On Vercel, import the repo and add the same two `NEXT_PUBLIC_SUPABASE_*` variables.
