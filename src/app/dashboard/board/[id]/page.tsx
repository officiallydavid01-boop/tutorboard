import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BoardPreview } from "@/components/BoardPreview";
import { Logo } from "@/components/Logo";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Study board" };

export default async function BoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: session } = await supabase
    .from("tb_sessions")
    .select("id, subject, title, status, join_code")
    .eq("id", id)
    .eq("tutor_id", user.id)
    .maybeSingle();
  if (!session) notFound();

  // The board change list comes from the same function guests use, so a long
  // class is not cut off by the table row limit.
  const { data: opsData } = await supabase.rpc("tb_board_read", {
    p_code: session.join_code as string,
    p_after: 0,
  });
  const ops = Array.isArray(opsData)
    ? (opsData as { id: number; op: unknown }[]).map((item) => item.op)
    : [];

  const ended = session.status === "ended";

  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Logo href="/dashboard" />
        <Link
          href="/dashboard"
          className="text-sm font-bold text-muted transition-colors hover:text-primary"
        >
          Back to dashboard
        </Link>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-5 pb-16 sm:px-8">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-muted">
            {session.subject} · Study board{ended ? " · Ended" : ""}
          </p>
          <h1 className="mt-1 font-display text-2xl font-extrabold text-ink sm:text-3xl">
            {session.title || session.subject}
          </h1>
          <p className="mt-1 text-sm font-semibold text-muted">
            {ended
              ? "This class has ended. This is the board saved from the class."
              : "This is the board of this class so far."}
          </p>
        </div>

        <BoardPreview ops={ops} />
      </div>
    </main>
  );
}
