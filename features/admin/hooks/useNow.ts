import { useSyncExternalStore } from "react";

const everyMinute = (onChange: () => void) => {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
};
const thisMinute = () => Math.floor(Date.now() / 60_000);
const onServer = () => null;

/**
 * The time, to the minute, for countdowns and Now / Today / This week. The
 * server render (and the first browser render, so they match) uses `from`,
 * the moment the data was read; after that, the browser's clock.
 */
export function useNow(from: Date): Date;
export function useNow(from: Date | null): Date | null;
export function useNow(from: Date | null): Date | null {
  const minute = useSyncExternalStore(everyMinute, thisMinute, onServer);
  if (minute === null) return from;
  return new Date(Math.max(minute * 60_000, from?.getTime() ?? 0));
}
