"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * How the trip page edits (PORTALS 9.3, reworked 2026-10-28): every fact in
 * Trip details has its own pencil and saves on its own (EditRow), and the
 * price, which is many lines at once, opens its editor from the pencil on
 * Guest pays and saves with its own button. There is no page-wide edit mode.
 *
 * `openPrice` opens the price editor; boats passed as `resized` had their
 * length changed, so the editor says Save reprices them from the rate.
 * `showDetails` brings Trip details into view (the gold "Fix the clash" and
 * "Move it" land there: change the times or the boat in place).
 */
const EditingContext = createContext<{
  priceOpen: boolean;
  resized: ReadonlySet<string>;
  openPrice: (resized?: string[]) => void;
  closePrice: () => void;
  showDetails: () => void;
}>({
  priceOpen: false,
  resized: new Set(),
  openPrice: () => {},
  closePrice: () => {},
  showDetails: () => {},
});

/** The id of the Trip details panel, for showDetails. */
export const TRIP_DETAILS_ID = "trip-details";

export function TripEditingProvider({ children }: { children: ReactNode }) {
  const [priceOpen, setPriceOpen] = useState(false);
  const [resized, setResized] = useState<ReadonlySet<string>>(() => new Set());

  const openPrice = useCallback((ids: string[] = []) => {
    setResized((all) => (ids.length === 0 ? all : new Set([...all, ...ids])));
    setPriceOpen(true);
  }, []);
  const closePrice = useCallback(() => {
    setPriceOpen(false);
    setResized(new Set());
  }, []);
  const showDetails = useCallback(() => {
    const el = document.getElementById(TRIP_DETAILS_ID);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.animate([{ boxShadow: "0 0 0 2px var(--ring)" }, { boxShadow: "0 0 0 2px transparent" }], {
      duration: 1600,
      easing: "ease-out",
    });
  }, []);

  const value = useMemo(
    () => ({ priceOpen, resized, openPrice, closePrice, showDetails }),
    [priceOpen, resized, openPrice, closePrice, showDetails]
  );
  return <EditingContext.Provider value={value}>{children}</EditingContext.Provider>;
}

export function useTripEditing() {
  return useContext(EditingContext);
}
