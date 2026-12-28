"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function JoinCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = code.trim().toUpperCase().replace(/\s+/g, "");
    if (clean.length < 4) {
      setError("Enter the class code from your tutor.");
      return;
    }
    setError(null);
    router.push(`/join/${encodeURIComponent(clean)}`);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <label htmlFor="join-code" className="text-sm font-bold text-ink">
        Have a class code?
      </label>
      <div className="flex gap-2">
        <input
          id="join-code"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          placeholder="ABC123"
          maxLength={8}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-extrabold uppercase tracking-[0.25em] text-ink placeholder:font-semibold placeholder:tracking-[0.2em] placeholder:text-muted/50 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <button
          type="submit"
          className="shrink-0 rounded-xl bg-board px-5 py-2.5 text-sm font-extrabold text-chalk transition-colors hover:bg-board-soft"
        >
          Join
        </button>
      </div>
      {error ? (
        <p className="text-sm font-semibold text-danger">{error}</p>
      ) : (
        <p className="text-sm text-muted">Use the code or link your tutor shared with you.</p>
      )}
    </form>
  );
}
