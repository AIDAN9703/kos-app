"use client";

import { useSyncExternalStore } from "react";
import { MAPS_READY_EVENT } from "./places";

const subscribe = (onReady: () => void) => {
  window.addEventListener(MAPS_READY_EVENT, onReady);
  return () => window.removeEventListener(MAPS_READY_EVENT, onReady);
};
const isReady = () => typeof window.google?.maps?.importLibrary === "function";

/**
 * Whether the Maps script (GoogleMapsScript) has loaded. A map waits for it:
 * mounted sooner, its provider would start a second copy of the script.
 */
export function useMapsReady(): boolean {
  return useSyncExternalStore(subscribe, isReady, () => false);
}
