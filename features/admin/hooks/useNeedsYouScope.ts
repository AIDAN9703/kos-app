import { useCallback, useSyncExternalStore } from "react";
import type { NeedsYouScope } from "@/features/reports/today.types";

/**
 * Mine or Everyone on Needs you, remembered per viewer in this browser (a
 * convenience: it can come back empty, and then it's Everyone). Today's pill
 * sets it; the bell follows it, in this tab and others.
 */

const CHANGED = "kos:needs-you-scope";

const keyFor = (viewerUserId: string | undefined) =>
  `kos.needsYou.scope.${viewerUserId ?? "anyone"}`;

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function read(key: string): NeedsYouScope {
  try {
    return window.localStorage.getItem(key) === "mine" ? "mine" : "everyone";
  } catch {
    return "everyone";
  }
}

const onServer = (): NeedsYouScope => "everyone";

export function useNeedsYouScope(
  viewerUserId: string | undefined
): [NeedsYouScope, (scope: NeedsYouScope) => void] {
  const key = keyFor(viewerUserId);
  const scope = useSyncExternalStore(subscribe, () => read(key), onServer);
  const set = useCallback(
    (next: NeedsYouScope) => {
      try {
        window.localStorage.setItem(key, next);
      } catch {
        /* storage blocked: it lasts until the page reloads */
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [key]
  );
  return [scope, set];
}
