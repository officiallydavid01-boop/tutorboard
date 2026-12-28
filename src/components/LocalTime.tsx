"use client";

import { formatDateTime } from "@/lib/format";
import { useHydrated } from "@/lib/use-hydrated";

/**
 * Shows a date/time in the viewer's own time zone.
 * Formats only after mount so server and client HTML match.
 */
export function LocalTime({ iso, className }: { iso: string; className?: string }) {
  const hydrated = useHydrated();
  return (
    <span className={className} suppressHydrationWarning>
      {hydrated ? formatDateTime(iso) : "…"}
    </span>
  );
}
