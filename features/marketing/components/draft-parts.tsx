"use client";

import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { AddAddressButton } from "./AddAddressButton";
import type { AutosaveState } from "./autosave";
import type { SendBlocker } from "./send-blockers";
import { SyncContactsButton } from "./SyncContactsButton";

/** The pieces of a draft's page: its numbered steps, the orange block, the save line, the bar. */

/** One of the four steps: its number, or a green tick once it's done, and what was picked or is missing. */
export function Step({
  n,
  title,
  done,
  says,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  /** "4,790 people", "HOLIDAY", or the first thing missing. */
  says: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full text-meta font-bold",
            done
              ? "bg-badge-success text-badge-success-foreground"
              : "bg-secondary text-secondary-foreground"
          )}
        >
          {done ? <Check className="size-4" /> : n}
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <h2 className="text-lead font-semibold">
            <span className="sr-only">
              Step {n}
              {done ? ", done" : ", not done"}:{" "}
            </span>
            {title}
          </h2>
          <p className="min-w-0 text-meta font-medium wrap-anywhere">{says}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/** Where the bar's gold button goes for what no step can fix. */
export const STOPS_ID = "before-it-goes";

/** What stops the campaign and isn't a blank to fill in: one orange block, each with its fix. */
export function StopsNotice({
  stops,
  pending,
  onFix,
}: {
  stops: SendBlocker[];
  pending: number;
  /** Everything but the address and the sync, whose buttons do it themselves. */
  onFix: (stop: SendBlocker) => void;
}) {
  if (stops.length === 0) return null;
  const fix = (stop: SendBlocker) => {
    if (stop.kind === "address") return stop.canFix ? <AddAddressButton /> : null;
    if (stop.kind === "sync") return <SyncContactsButton pending={pending} variant="ink" />;
    const words = stop.kind === "gone" ? "see what went out" : stop.fix;
    return (
      <Button type="button" variant="ink" size="pill-sm" onClick={() => onFix(stop)}>
        {words.charAt(0).toUpperCase() + words.slice(1)}
      </Button>
    );
  };
  return (
    <Notice id={STOPS_ID} tone="warning" className="scroll-mt-5">
      <ul className="divide-y divide-border">
        {stops.map((stop) => (
          <li
            // Not the sync's words: they count what's left, and a new key would restart it halfway.
            key={stop.kind === "field" ? stop.message : stop.kind}
            className="flex flex-col items-start gap-2.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <span className="min-w-0 font-semibold wrap-anywhere">{stop.message}</span>
            {fix(stop)}
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/** "Saved", "Saving…", or why it isn't: always in view, in the bar. */
export function SaveLine({ state }: { state: AutosaveState }) {
  const words = {
    saved: "Saved",
    saving: "Saving…",
    retrying: "Couldn't save, retrying",
    refused: `Not saved: ${state.error}`,
  }[state.phase];
  const failed = state.phase === "retrying" || state.phase === "refused";
  return (
    <span role="status" className={cn("wrap-anywhere", failed && "font-semibold text-warning")}>
      {words}
    </span>
  );
}

/** The bar at the bottom: how far it is, whether it's saved, and the one gold button. */
export function DraftBar({
  stepsDone,
  save,
  next,
  waiting,
  onNext,
}: {
  stepsDone: number;
  save: AutosaveState;
  /** The gold button's words; null when what's left is someone else's to do. */
  next: string | null;
  /** Said instead of the button then. */
  waiting: string;
  onNext: () => void;
}) {
  return (
    <div className="glass-panel sticky bottom-0 z-30 mt-5 flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:pl-5">
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-3 text-meta max-sm:px-2 max-sm:pt-1">
        <span className="font-semibold">{stepsDone} of 4 done</span>
        <SaveLine state={save} />
      </p>
      {next ? (
        <Button type="button" size="next" className="shrink-0 max-sm:w-full" onClick={onNext}>
          {next}
        </Button>
      ) : (
        <p className="text-body font-semibold max-sm:px-2 max-sm:pb-1">{waiting}</p>
      )}
    </div>
  );
}
