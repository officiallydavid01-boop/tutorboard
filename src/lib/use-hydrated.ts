"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** True on the client after hydration. False during server render and hydration. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
}
