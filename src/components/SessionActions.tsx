"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setSessionStatus } from "@/app/dashboard/actions";
import type { SessionStatus } from "@/lib/types";

type Props = {
  sessionId: string;
  joinCode: string;
  status: SessionStatus;
};

export function SessionActions({ sessionId, joinCode, status }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function change(next: "live" | "ended") {
    setError(null);
    startTransition(async () => {
      const result = await setSessionStatus(sessionId, next);
      if (result?.error) setError(result.error);
      router.refresh();
    });
  }

  if (status === "ended") {
    return (
      <div className="flex flex-col items-stretch gap-2 sm:items-end">
        <Link
          href={`/dashboard/board/${sessionId}`}
          className="rounded-xl border border-line bg-surface px-4 py-2.5 text-center text-sm font-extrabold text-ink transition-colors hover:border-primary/50 hover:text-primary"
        >
          View study board
        </Link>
        <p className="text-sm font-semibold text-muted sm:text-right">This class has ended.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <Link
          href={`/lobby/${joinCode}`}
          className="rounded-xl border border-line bg-surface px-4 py-2.5 text-center text-sm font-extrabold text-ink transition-colors hover:border-primary/50 hover:text-primary"
        >
          {status === "live" ? "Open class" : "Open lobby"}
        </Link>
        {status === "scheduled" ? (
          <button
            type="button"
            onClick={() => change("live")}
            disabled={pending}
            className="rounded-xl bg-primary px-4 py-2.5 text-sm font-extrabold text-white shadow-md shadow-primary/20 transition-colors hover:bg-primary-dark disabled:opacity-60"
          >
            {pending ? "Starting…" : "Start class"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => change("ended")}
            disabled={pending}
            className="rounded-xl border border-danger/40 px-4 py-2.5 text-sm font-extrabold text-danger transition-colors hover:bg-danger/5 disabled:opacity-60"
          >
            {pending ? "Ending…" : "End class"}
          </button>
        )}
      </div>
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
    </div>
  );
}
