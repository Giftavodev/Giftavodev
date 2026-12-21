"use client";

import { useSyncExternalStore } from "react";

/**
 * A media query as React state. The server (and hydration) answer `false`, so
 * the first client render matches the HTML; the real answer arrives on the
 * next render.
 */
export const useMedia = (query: string): boolean =>
  useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
