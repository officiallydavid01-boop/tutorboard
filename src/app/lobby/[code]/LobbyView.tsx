"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Countdown } from "@/components/Countdown";
import { CopyJoinLink } from "@/components/CopyJoinLink";
import { LocalTime } from "@/components/LocalTime";
import { Logo } from "@/components/Logo";
import { setSessionStatus } from "@/app/dashboard/actions";
import { initials } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { useHydrated } from "@/lib/use-hydrated";
import type { ClassInfo, Participant, SessionStatus } from "@/lib/types";

type Props = {
  code: string;
  info: ClassInfo;
  isTutor: boolean;
  viewerName: string;
};

type Member = { guestId: string; name: string };

const subscribeNothing = () => () => {};

function readMemberRaw(sessionId: string): string | null {
  try {
    return localStorage.getItem(`tb_member_${sessionId}`);
  } catch {
    return null;
  }
}

export function LobbyView({ code, info: initialInfo, isTutor, viewerName }: Props) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [info, setInfo] = useState<ClassInfo>(initialInfo);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [busy, setBusy] = useState<"start" | "end" | "leave" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rawMember = useSyncExternalStore(
    subscribeNothing,
    () => readMemberRaw(info.session_id),
    () => null
  );

  const member = useMemo<Member | null>(() => {
    if (isTutor || !hydrated || !rawMember) return null;
    try {
      const parsed = JSON.parse(rawMember) as Partial<Member>;
      return parsed.guestId && parsed.name
        ? { guestId: parsed.guestId, name: parsed.name }
        : null;
    } catch {
      return null;
    }
  }, [isTutor, hydrated, rawMember]);

  const ready = isTutor || hydrated;

  // Student check: no saved seat means they skipped the name step.
  useEffect(() => {
    if (isTutor || !hydrated) return;
    if (!member) {
      router.replace(`/join/${encodeURIComponent(code)}`);
      return;
    }
    // Confirm the seat still exists (for example after a page refresh).
    const supabase = createClient();
    void supabase.rpc("tb_join_lobby", {
      p_code: code,
      p_guest_id: member.guestId,
      p_name: member.name,
    });
  }, [isTutor, hydrated, member, code, router]);

  // Live updates. The tutor is signed in, so Realtime works for them.
  // Students have no account, so they ask again by join code every few seconds.
  const guestId = member?.guestId ?? null;
  useEffect(() => {
    const supabase = createClient();
    const sessionId = info.session_id;

    async function refreshParticipants() {
      if (isTutor) {
        const { data } = await supabase
          .from("tb_participants")
          .select("id, name, joined_at")
          .eq("session_id", sessionId)
          .order("joined_at", { ascending: true });
        if (data) {
          setParticipants(
            data.map((row: { id: string; name: string; joined_at: string }) => ({
              id: row.id,
              name: row.name,
              joined_at: row.joined_at,
              is_you: false,
            }))
          );
        }
        return;
      }
      const { data } = await supabase.rpc("tb_lobby_participants", {
        p_code: code,
        p_guest_id: guestId,
      });
      if (Array.isArray(data)) setParticipants(data as Participant[]);
    }

    async function refreshStatus() {
      if (isTutor) {
        const { data } = await supabase
          .from("tb_sessions")
          .select("status")
          .eq("id", sessionId)
          .maybeSingle();
        if (data?.status) {
          const next = data.status as SessionStatus;
          setInfo((prev) => (prev.status === next ? prev : { ...prev, status: next }));
        }
        return;
      }
      const { data } = await supabase.rpc("tb_lookup_session", { p_code: code });
      const next = (data as ClassInfo | null)?.status;
      if (next) setInfo((prev) => (prev.status === next ? prev : { ...prev, status: next }));
    }

    let channel: ReturnType<typeof supabase.channel> | null = null;
    if (isTutor) {
      channel = supabase
        .channel(`tb-lobby-${sessionId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "tb_participants",
            filter: `session_id=eq.${sessionId}`,
          },
          () => {
            void refreshParticipants();
          }
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "tb_sessions",
            filter: `id=eq.${sessionId}`,
          },
          (payload: { new: { status?: SessionStatus } }) => {
            const next = payload.new.status;
            if (next) {
              setInfo((prev) => (prev.status === next ? prev : { ...prev, status: next }));
            }
          }
        )
        .subscribe();
    }

    const start = setTimeout(() => {
      void refreshParticipants();
      void refreshStatus();
    }, 0);
    const poll = setInterval(() => {
      void refreshParticipants();
      void refreshStatus();
    }, isTutor ? 15000 : 4000);

    return () => {
      clearTimeout(start);
      clearInterval(poll);
      if (channel) supabase.removeChannel(channel);
    };
  }, [info.session_id, isTutor, code, guestId]);

  async function changeStatus(next: "live" | "ended") {
    setError(null);
    setBusy(next === "live" ? "start" : "end");
    const result = await setSessionStatus(info.session_id, next);
    if (result?.error) {
      setError(result.error);
    } else {
      setInfo((prev) => ({ ...prev, status: next }));
    }
    setBusy(null);
  }

  async function leave() {
    if (!member) return;
    setBusy("leave");
    try {
      const supabase = createClient();
      await supabase.rpc("tb_leave_lobby", {
        p_session_id: info.session_id,
        p_guest_id: member.guestId,
      });
    } catch {
      // Leaving is best-effort. The tutor can still see the refreshed list.
    }
    router.push(`/join/${encodeURIComponent(code)}`);
  }

  if (!ready) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center">
        <Logo href="/" />
        <p className="text-sm font-semibold text-muted">Finding your seat…</p>
      </main>
    );
  }

  const isLive = info.status === "live";
  const isEnded = info.status === "ended";
  const waitingLabel = isTutor ? "In the lobby" : "Waiting with you";

  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Logo href={isTutor ? "/dashboard" : "/"} />
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`truncate rounded-full px-3 py-1 text-xs font-extrabold ${
              isTutor
                ? "bg-board text-chalk"
                : "border border-line bg-surface text-muted"
            }`}
          >
            {isTutor ? `Tutor · ${viewerName}` : member?.name ?? "Student"}
          </span>
          {isTutor ? (
            <Link
              href="/dashboard"
              className="shrink-0 text-sm font-bold text-muted transition-colors hover:text-primary"
            >
              Dashboard
            </Link>
          ) : (
            <button
              type="button"
              onClick={leave}
              disabled={busy === "leave"}
              className="shrink-0 text-sm font-bold text-muted transition-colors hover:text-danger disabled:opacity-60"
            >
              {busy === "leave" ? "Leaving…" : "Leave"}
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-5 pb-16 sm:px-8">
        <section className="board-surface relative overflow-hidden rounded-[28px] p-6 text-chalk shadow-xl shadow-board/20 sm:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-chalk/10 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.16em] text-note">
                  {info.subject}
                </span>
                {isLive && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-chalk/25 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-chalk">
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                    Live now
                  </span>
                )}
                {isEnded && (
                  <span className="rounded-full border border-chalk/20 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-chalk/70">
                    Ended
                  </span>
                )}
              </div>
              <h1 className="mt-3 font-display text-3xl font-extrabold leading-tight sm:text-4xl">
                {info.title || info.subject}
              </h1>
              <p className="mt-2 text-sm font-semibold text-chalk/75">
                with {info.tutor_name} · <LocalTime iso={info.starts_at} />
              </p>
            </div>

            {info.status === "scheduled" && (
              <div className="note-surface w-fit shrink-0 rounded-2xl px-5 py-3.5 text-ink">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-ink/55">
                  {isTutor ? "Doors open" : "Class begins"}
                </p>
                <p className="font-display text-xl font-extrabold">
                  <Countdown startsAt={info.starts_at} status={info.status} />
                </p>
              </div>
            )}
          </div>
        </section>

        <div className="grid items-start gap-5 lg:grid-cols-5">
          <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm sm:p-6 lg:col-span-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-extrabold text-ink">{waitingLabel}</h2>
              <span className="rounded-full bg-paper px-3 py-1 text-xs font-extrabold text-muted">
                {participants.length} {participants.length === 1 ? "student" : "students"}
              </span>
            </div>

            {isTutor && !isEnded && (
              <div className="mt-4">
                <CopyJoinLink code={code} />
              </div>
            )}

            {participants.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-dashed border-line bg-paper/60 px-5 py-7 text-center">
                <p className="font-extrabold text-ink">No one here yet</p>
                <p className="mx-auto mt-1 max-w-xs text-sm text-muted">
                  {isTutor
                    ? "Share the join link. Students who open it appear here right away."
                    : "You are first. Tell your classmates to open the link too."}
                </p>
              </div>
            ) : (
              <ul className="mt-5 flex flex-col gap-2.5">
                {participants.map((person) => (
                  <li
                    key={person.id}
                    className="flex items-center gap-3 rounded-2xl border border-line/80 bg-paper/50 px-3.5 py-2.5"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-note text-xs font-extrabold text-ink">
                      {initials(person.name)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-ink">
                      {person.name}
                    </span>
                    {person.is_you && (
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-primary">
                        You
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-4 lg:col-span-2">
            {isEnded ? (
              <div className="rounded-3xl border border-line bg-surface p-6 shadow-sm">
                <p className="font-display text-xl font-extrabold text-ink">This class has ended</p>
                <p className="mt-1.5 text-sm text-muted">
                  {isTutor
                    ? "Nice work. Create a new class from your dashboard when you are ready."
                    : `Thanks for joining ${info.tutor_name}'s class.`}
                </p>
                <Link
                  href={isTutor ? "/dashboard" : "/"}
                  className="mt-4 inline-block rounded-xl bg-primary px-5 py-2.5 text-sm font-extrabold text-white hover:bg-primary-dark"
                >
                  {isTutor ? "Back to dashboard" : "Go home"}
                </Link>
              </div>
            ) : isLive ? (
              <div className="rounded-3xl border border-primary/25 bg-primary/10 p-6">
                <p className="inline-flex items-center gap-2 font-display text-xl font-extrabold text-ink">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  Class is live
                </p>
                <p className="mt-2 text-sm leading-relaxed text-ink/75">
                  Live video, screen share and the study board arrive in the next step.
                  For now, this page shows everyone who is in class.
                </p>
                {isTutor ? (
                  <>
                    <button
                      type="button"
                      onClick={() => changeStatus("ended")}
                      disabled={busy !== null}
                      className="mt-5 w-full rounded-xl border border-danger/40 bg-surface px-4 py-3 text-sm font-extrabold text-danger transition-colors hover:bg-danger/5 disabled:opacity-60"
                    >
                      {busy === "end" ? "Ending…" : "End class"}
                    </button>
                    {error && <p className="mt-2 text-sm font-semibold text-danger">{error}</p>}
                  </>
                ) : (
                  <p className="mt-4 text-sm font-bold text-primary">
                    Keep this page open. {info.tutor_name} is in class now.
                  </p>
                )}
              </div>
            ) : isTutor ? (
              <div className="rounded-3xl border border-line bg-surface p-6 shadow-sm">
                <p className="font-display text-xl font-extrabold text-ink">Your lobby is open</p>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Start class when your students are here. Everyone in the lobby sees it the
                  moment you start.
                </p>
                <button
                  type="button"
                  onClick={() => changeStatus("live")}
                  disabled={busy !== null}
                  className="mt-5 w-full rounded-xl bg-primary px-4 py-3 text-base font-extrabold text-white shadow-lg shadow-primary/20 transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy === "start" ? "Starting…" : "Start class"}
                </button>
                {error && <p className="mt-2 text-sm font-semibold text-danger">{error}</p>}
              </div>
            ) : (
              <div className="rounded-3xl border border-line bg-surface p-6 shadow-sm">
                <p className="font-display text-xl font-extrabold text-ink">You are in the lobby</p>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Keep this page open. {info.tutor_name} will start the class soon. You will
                  see “Class is live” here the moment it starts.
                </p>
                <p className="mt-4 rounded-xl bg-note/60 px-3.5 py-2.5 text-sm font-semibold text-ink/80">
                  Tip: come back a few minutes early, so you do not miss the start.
                </p>
              </div>
            )}

            {!isTutor && !isEnded && (
              <button
                type="button"
                onClick={leave}
                disabled={busy === "leave"}
                className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm font-extrabold text-muted transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-60 sm:hidden"
              >
                {busy === "leave" ? "Leaving…" : "Leave lobby"}
              </button>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
