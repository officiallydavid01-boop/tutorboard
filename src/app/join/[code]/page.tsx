import Link from "next/link";
import { LocalTime } from "@/components/LocalTime";
import { Logo } from "@/components/Logo";
import { createClient } from "@/lib/supabase/server";
import type { ClassInfo } from "@/lib/types";
import { JoinForm } from "./JoinForm";

export const metadata = { title: "Join your class" };

export default async function JoinPage({ params }: PageProps<"/join/[code]">) {
  const { code } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("tb_lookup_session", { p_code: code });
  const info = (data as ClassInfo | null) ?? null;

  if (!info) {
    return (
      <main className="flex flex-1 flex-col">
        <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
          <Logo />
          <Link href="/" className="text-sm font-bold text-muted hover:text-primary">
            ← Home
          </Link>
        </header>
        <section className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-16">
          <div className="rounded-3xl border border-line bg-surface p-7 text-center shadow-xl shadow-board/10">
            <p className="font-display text-2xl font-extrabold text-ink">
              We could not find that class
            </p>
            <p className="mt-2 text-sm text-muted">
              Check the link or the class code. Ask your tutor to send it again.
            </p>
            <Link
              href="/"
              className="mt-5 inline-block rounded-xl bg-primary px-5 py-2.5 text-sm font-extrabold text-white hover:bg-primary-dark"
            >
              Go home
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <Link href="/" className="text-sm font-bold text-muted hover:text-primary">
          ← Home
        </Link>
      </header>

      <section className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-16 sm:px-0">
        <div className="overflow-hidden rounded-3xl border border-line bg-surface shadow-xl shadow-board/10">
          <div className="board-surface px-6 py-6 text-chalk sm:px-7">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-chalk/60">
              You are invited to a class
            </p>
            <p className="mt-2 rounded-full bg-chalk/10 px-3 py-1 text-xs font-extrabold uppercase tracking-[0.14em] text-note inline-block">
              {info.subject}
            </p>
            <h1 className="mt-3 font-display text-2xl font-extrabold leading-snug sm:text-3xl">
              {info.title || info.subject}
            </h1>
            <p className="mt-2 text-sm font-semibold text-chalk/75">
              with {info.tutor_name}
            </p>
            <p className="mt-1 text-sm font-semibold text-chalk/60">
              <LocalTime iso={info.starts_at} />
            </p>
          </div>

          <div className="px-6 py-6 sm:px-7">
            {info.status === "ended" ? (
              <div className="text-center">
                <p className="font-display text-xl font-extrabold text-ink">This class has ended</p>
                <p className="mt-1.5 text-sm text-muted">
                  Ask {info.tutor_name} when the next class is, or go back home.
                </p>
                <Link
                  href="/"
                  className="mt-5 inline-block rounded-xl bg-primary px-5 py-2.5 text-sm font-extrabold text-white hover:bg-primary-dark"
                >
                  Go home
                </Link>
              </div>
            ) : (
              <JoinForm code={code} session={info} />
            )}
          </div>
        </div>
        <p className="mt-4 text-center text-sm text-muted">
          No account needed. Just your name.
        </p>
      </section>
    </main>
  );
}
