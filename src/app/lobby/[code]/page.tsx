import Link from "next/link";
import { Logo } from "@/components/Logo";
import { createClient } from "@/lib/supabase/server";
import type { ClassInfo } from "@/lib/types";
import { LobbyView } from "./LobbyView";

export const metadata = { title: "Class lobby" };

export default async function LobbyPage({ params }: PageProps<"/lobby/[code]">) {
  const { code } = await params;
  const supabase = await createClient();

  const { data } = await supabase.rpc("tb_lookup_session", { p_code: code });
  const info = (data as ClassInfo | null) ?? null;

  if (!info) {
    return (
      <main className="flex flex-1 flex-col">
        <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
          <Logo />
          <Link href="/" className="text-sm font-bold text-muted hover:text-primary">
            ← Home
          </Link>
        </header>
        <section className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-16">
          <div className="rounded-3xl border border-line bg-surface p-7 text-center shadow-xl shadow-board/10">
            <p className="font-display text-2xl font-extrabold text-ink">
              This lobby does not exist
            </p>
            <p className="mt-2 text-sm text-muted">
              Check the link, or ask your tutor to send it again.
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

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isTutor = !!user && user.id === info.tutor_id;

  let viewerName = "";
  if (isTutor && user) {
    const { data: profile } = await supabase
      .from("tb_profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle();
    viewerName = (profile?.display_name as string | undefined) || "Tutor";
  }

  return (
    <LobbyView
      code={code.toUpperCase()}
      info={info}
      isTutor={isTutor}
      viewerName={viewerName}
    />
  );
}
