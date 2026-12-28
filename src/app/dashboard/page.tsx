import { redirect } from "next/navigation";
import { CopyJoinLink } from "@/components/CopyJoinLink";
import { LocalTime } from "@/components/LocalTime";
import { Logo } from "@/components/Logo";
import { SessionActions } from "@/components/SessionActions";
import { createClient } from "@/lib/supabase/server";
import type { SessionRow, SessionStatus } from "@/lib/types";
import { signOut } from "./actions";
import { CreateSessionForm } from "./CreateSessionForm";

export const metadata = { title: "Tutor dashboard" };

function pillClass(status: SessionStatus): string {
  if (status === "live") return "border-primary/25 bg-primary/10 text-primary";
  if (status === "ended") return "border-line bg-ink/5 text-muted";
  return "border-accent/40 bg-accent/15 text-ink";
}

function pillLabel(status: SessionStatus): string {
  if (status === "live") return "Live now";
  if (status === "ended") return "Ended";
  return "Scheduled";
}

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const params = await searchParams;
  const created = typeof params.created === "string" ? params.created : undefined;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profileData }, { data: sessionData }] = await Promise.all([
    supabase.from("tb_profiles").select("display_name").eq("id", user.id).maybeSingle(),
    supabase
      .from("tb_sessions")
      .select("id, subject, title, starts_at, join_code, status")
      .eq("tutor_id", user.id)
      .order("starts_at", { ascending: true }),
  ]);

  const displayName = (profileData?.display_name as string | undefined) || "Tutor";
  const sessions = (sessionData ?? []) as SessionRow[];

  const counts: Record<string, number> = {};
  if (sessions.length > 0) {
    const { data: rows } = await supabase
      .from("tb_participants")
      .select("session_id")
      .in(
        "session_id",
        sessions.map((session) => session.id)
      );
    for (const row of rows ?? []) {
      const id = row.session_id as string;
      counts[id] = (counts[id] ?? 0) + 1;
    }
  }

  const rank: Record<SessionStatus, number> = { live: 0, scheduled: 1, ended: 2 };
  const ordered = [...sessions].sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    const aTime = new Date(a.starts_at).getTime();
    const bTime = new Date(b.starts_at).getTime();
    return a.status === "ended" ? bTime - aTime : aTime - bTime;
  });

  const createdSession = created ? sessions.find((s) => s.join_code === created) : undefined;

  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Logo href="/dashboard" />
        <div className="flex items-center gap-3">
          <span className="hidden text-sm font-bold text-muted sm:inline">
            Hi, {displayName}
          </span>
          <form action={signOut}>
            <button
              type="submit"
              className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-extrabold text-ink transition-colors hover:border-danger/40 hover:text-danger"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-6xl items-start gap-6 px-5 pb-16 sm:px-8 lg:grid-cols-[380px_1fr]">
        <div className="flex flex-col gap-4">
          <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm sm:p-6">
            <h1 className="font-display text-xl font-extrabold text-ink">Start a new class</h1>
            <p className="mt-1 mb-4 text-sm text-muted">
              Set the subject and time. You get a join link to share.
            </p>
            <CreateSessionForm />
          </section>

          <section className="rounded-3xl border border-dashed border-line bg-surface/60 p-5 text-sm text-muted">
            <p className="font-extrabold text-ink">How it works</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>Create a class. You get a join link and a code.</li>
              <li>Send the link to your students on WhatsApp.</li>
              <li>They type a name and wait in the lobby.</li>
              <li>Open the lobby, then start class when students arrive.</li>
            </ol>
          </section>
        </div>

        <div className="flex flex-col gap-4">
          {createdSession && (
            <div className="flex items-start gap-3 rounded-2xl border border-accent/50 bg-note/60 px-5 py-4">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-board text-xs font-extrabold text-chalk">
                ✓
              </span>
              <div>
                <p className="font-extrabold text-ink">Your class is ready. Share the join link!</p>
                <p className="text-sm text-muted">
                  It is highlighted below. Students who open the link join the lobby right away.
                </p>
              </div>
            </div>
          )}

          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-xl font-extrabold text-ink">Your classes</h2>
            <span className="text-sm font-semibold text-muted">
              {sessions.length} {sessions.length === 1 ? "class" : "classes"}
            </span>
          </div>

          {ordered.length === 0 ? (
            <div className="rounded-3xl border border-line bg-surface p-8 text-center shadow-sm">
              <p className="font-display text-lg font-extrabold text-ink">No classes yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
                Create your first class on the left. It takes 10 seconds, and you get a
                link to share with your classmates.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-4">
              {ordered.map((session) => {
                const isNew = session.join_code === created;
                const waiting = counts[session.id] ?? 0;
                return (
                  <li
                    key={session.id}
                    className={`rounded-3xl border bg-surface p-5 shadow-sm transition-shadow sm:p-6 ${
                      isNew ? "border-accent ring-2 ring-accent/60" : "border-line"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-board px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-chalk">
                            {session.subject}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${pillClass(session.status)}`}
                          >
                            {pillLabel(session.status)}
                          </span>
                          {isNew && (
                            <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-ink">
                              New
                            </span>
                          )}
                        </div>
                        <h3 className="mt-2.5 font-display text-xl font-extrabold leading-snug text-ink">
                          {session.title || session.subject}
                        </h3>
                        <p className="mt-1 text-sm font-semibold text-muted">
                          <LocalTime iso={session.starts_at} />
                          {session.status !== "ended" && (
                            <>
                              {" · "}
                              {waiting === 0
                                ? "No one in the lobby yet"
                                : `${waiting} ${waiting === 1 ? "student" : "students"} in the lobby`}
                            </>
                          )}
                        </p>
                      </div>
                      <SessionActions
                        sessionId={session.id}
                        joinCode={session.join_code}
                        status={session.status}
                      />
                    </div>

                    {session.status !== "ended" && (
                      <div className="mt-4 border-t border-line/80 pt-4">
                        <CopyJoinLink code={session.join_code} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </main>
  );
}
