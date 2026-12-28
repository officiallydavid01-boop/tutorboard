"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ClassInfo } from "@/lib/types";

const subscribe = () => () => {};

function readSavedName(): string {
  try {
    return localStorage.getItem("tb_name") ?? "";
  } catch {
    return "";
  }
}

type Props = {
  code: string;
  session: ClassInfo;
};

export function JoinForm({ code, session }: Props) {
  const router = useRouter();
  const savedName = useSyncExternalStore(subscribe, readSavedName, () => "");
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = typedName ?? savedName;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = name.trim().replace(/\s+/g, " ");
    if (clean.length < 2) {
      setError("Please enter your name.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      let guestId = localStorage.getItem("tb_guest_id");
      if (!guestId) {
        guestId = crypto.randomUUID();
        localStorage.setItem("tb_guest_id", guestId);
      }

      const { data, error: rpcError } = await supabase.rpc("tb_join_lobby", {
        p_code: code,
        p_guest_id: guestId,
        p_name: clean,
      });

      if (rpcError) {
        setError(rpcError.message || "Could not join the lobby. Try again.");
        return;
      }

      const joined = data as (ClassInfo & { participant_id: string }) | null;
      if (!joined) {
        setError("Could not join the lobby. Try again.");
        return;
      }

      localStorage.setItem("tb_name", clean);
      localStorage.setItem(
        `tb_member_${session.session_id}`,
        JSON.stringify({ guestId, name: clean })
      );
      router.push(`/lobby/${encodeURIComponent(code.toUpperCase())}`);
    } catch {
      setError("Could not join right now. Check your internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
        Your name
        <input
          value={name}
          onChange={(event) => setTypedName(event.target.value)}
          placeholder="e.g. Maya"
          autoComplete="name"
          autoFocus
          maxLength={40}
          className="rounded-xl border border-line bg-surface px-4 py-3 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <span className="text-xs font-semibold text-muted">
          Your tutor and classmates will see this name in the lobby.
        </span>
      </label>

      {error && (
        <p className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-2.5 text-sm font-semibold text-danger">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="rounded-xl bg-primary px-4 py-3 text-base font-extrabold text-white shadow-lg shadow-primary/20 transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? "Finding your seat…" : "Join the lobby"}
      </button>
    </form>
  );
}
