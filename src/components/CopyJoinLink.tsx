"use client";

import { useRef, useState, useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function CopyJoinLink({ code }: { code: string }) {
  const origin = useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => ""
  );
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const link = origin ? `${origin}/join/${code}` : `/join/${code}`;

  async function copy(text: string, what: "link" | "code") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), 1800);
    } catch {
      window.prompt("Copy this:", text);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs font-semibold text-ink/80 sm:text-sm">
          {link}
        </span>
        <button
          type="button"
          onClick={() => copy(link, "link")}
          className="shrink-0 rounded-lg bg-board px-3 py-1.5 text-xs font-extrabold text-chalk transition-colors hover:bg-board-soft"
        >
          {copied === "link" ? "Copied!" : "Copy link"}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-muted">Class code:</span>
        <span className="rounded-lg bg-note px-2.5 py-1 font-mono text-sm font-extrabold tracking-[0.2em] text-ink">
          {code}
        </span>
        <button
          type="button"
          onClick={() => copy(code, "code")}
          className="rounded-lg border border-line px-2.5 py-1 text-xs font-extrabold text-ink transition-colors hover:border-primary/50 hover:text-primary"
        >
          {copied === "code" ? "Copied!" : "Copy code"}
        </button>
      </div>
    </div>
  );
}
