import Link from "next/link";

export function Logo({ href = "/", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 group">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-board text-chalk shadow-sm ring-1 ring-board-soft">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M7 9c1.8-1.6 3.3 1.6 5 .1s3.3 1.6 5 0" />
          <path d="M8 20l4-2 4 2" />
        </svg>
      </span>
      {!compact && (
        <span className="font-display text-lg font-extrabold tracking-tight text-ink">
          Tutor<span className="text-primary">Board</span>
        </span>
      )}
    </Link>
  );
}
