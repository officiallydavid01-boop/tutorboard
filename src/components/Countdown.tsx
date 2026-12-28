"use client";

import { useSyncExternalStore } from "react";

const ONE_SECOND = 1000;

function subscribeTick(onChange: () => void) {
  const id = setInterval(onChange, ONE_SECOND);
  return () => clearInterval(id);
}

function getTick(): number {
  return Math.floor(Date.now() / ONE_SECOND);
}

function getServerTick(): number | null {
  return null;
}

function formatRemaining(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) return `${hours}h ${pad(minutes)}m`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function Countdown({ startsAt, status }: { startsAt: string; status: string }) {
  const tick = useSyncExternalStore(subscribeTick, getTick, getServerTick);

  if (status === "live") return <span>Live now</span>;
  if (status === "ended") return <span>Ended</span>;
  if (tick === null) return <span>…</span>;

  const diff = new Date(startsAt).getTime() - tick * ONE_SECOND;
  if (diff <= 0) return <span>Starting soon</span>;
  return <span>Starts in {formatRemaining(diff)}</span>;
}
