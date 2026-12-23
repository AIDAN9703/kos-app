"use client";

import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { AddAddressButton } from "./AddAddressButton";
import type { AutosaveState } from "./autosave";
import { unsyncedLine } from "./screen-words";
import { fixWords, type CampaignFieldId, type SendBlocker } from "./send-blockers";
import { SyncContactsButton } from "./SyncContactsButton";

/** The pieces of a draft's page: its sections, the amber block, the save line, the bar. */

/** One section of the email's settings, with how it stands at the right of its title. */
export function DraftSection({
  title,
  problem,
  complete = false,
  children,
}: {
  title: string;
  /** "Missing subject line", "Offer unavailable"; null with nothing wrong. */
  problem: string | null;
  /** Someone has filled it in: the check. With nothing picked, or its default, it says nothing. */
  complete?: boolean;
  children: ReactNode;
}) {
  return (
    <GlassPanel
      title={title}
      aside={
        problem !== null ? (
          <span className="min-w-0 text-right text-[13px] font-medium text-warning">{problem}</span>
        ) : complete ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted-foreground">
            <Check aria-hidden className="size-4 text-success" />
            Complete
          </span>
        ) : null
      }
    >
      {children}
    </GlassPanel>
  );
}

const STOPS_ID = "needs-attention";
const stopId = (index: number) => `${STOPS_ID}-${index}`;

/** Takes the cursor to a row of the page's amber block: to its button, if this person has one. */
export function focusStop(index = 0): void {
  const stops = document.getElementById(STOPS_ID);
  const row = document.getElementById(stopId(index))?.closest("li");
  stops?.scrollIntoView({ block: "center" });
  (row?.querySelector("button") ?? stops)?.focus({ preventScroll: true });
}

/**
 * The amber block's rows about one field, by id, for its aria-describedby: what's wrong is said
 * there, so the field is only outlined. Undefined when there are none.
 */
export function stopsAbout(stops: SendBlocker[], field: CampaignFieldId): string | undefined {
  const rows = stops.flatMap((stop, i) =>
    stop.kind === "field" && stop.field === field ? [stopId(i)] : []
  );
  return rows.join(" ") || undefined;
}

/**
 * What stops the campaign, or the welcome email, and isn't a blank to fill in: one amber block,
 * each with its fix.
 */
export function StopsNotice({
  stops,
  pending,
  onFix,
  inDialog = false,
  disabled = false,
}: {
  stops: SendBlocker[];
  pending: number;
  /** Everything but the address and the sync, whose buttons do it themselves. */
  onFix: (stop: SendBlocker) => void;
  /** The review's own, over the page's. */
  inDialog?: boolean;
  /** While it's being sent: no fix can be pressed. */
  disabled?: boolean;
}) {
  if (stops.length === 0) return null;
  const fix = (stop: SendBlocker) => {
    if (stop.kind === "address") return stop.canFix ? <AddAddressButton /> : null;
    if (stop.kind === "sync") return <SyncContactsButton pending={pending} variant="warning" />;
    return (
      <Button type="button" variant="warning" size="pill-sm" onClick={() => onFix(stop)}>
        {fixWords(stop)}
      </Button>
    );
  };
  return (
    <Notice
      id={inDialog ? undefined : STOPS_ID}
      role={inDialog ? "alert" : undefined}
      tone="warning"
      title="Needs attention"
      tabIndex={-1}
      className="scroll-mt-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <fieldset disabled={disabled} className="min-w-0">
        <ul className="divide-y divide-border text-sm">
          {stops.map((stop, i) => (
            <li
              // Not the sync's words: they count what's left, and a new key would restart it halfway.
              key={stop.kind === "field" ? stop.message : stop.kind}
              className="flex flex-col items-start gap-2.5 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between sm:gap-5"
            >
              <span id={inDialog ? undefined : stopId(i)} className="min-w-0 wrap-anywhere">
                {stop.message}
              </span>
              {fix(stop)}
            </li>
          ))}
        </ul>
      </fieldset>
    </Notice>
  );
}

/** Contact changes a send would go without, and the button that brings them in. */
export function UnsyncedNotice({ pending }: { pending: number }) {
  if (pending === 0) return null;
  return (
    <Notice
      tone="note"
      className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-5"
    >
      <div className="min-w-0">
        <p className="font-semibold">Contacts not synced</p>
        <p className="text-pretty text-muted-foreground">{unsyncedLine(pending)}</p>
      </div>
      <SyncContactsButton pending={pending} />
    </Notice>
  );
}

/** "Saved", "Saving…", or why it isn't: always in view, in the bar. */
export function SaveLine({ state }: { state: AutosaveState }) {
  const words = {
    saved: "Saved",
    saving: "Saving…",
    retrying: "Not saved. Retrying…",
    refused: `Not saved: ${state.error}`,
  }[state.phase];
  const failed = state.phase === "retrying" || state.phase === "refused";
  return (
    <span
      role="status"
      className={cn(
        "text-[13px] wrap-anywhere",
        failed ? "font-medium text-warning" : "text-muted-foreground"
      )}
    >
      {words}
    </span>
  );
}

/** The bar at the bottom: whether it's saved, what's missing, and the page's one gold button. */
export function DraftBar({
  save,
  progress,
  onReview,
}: {
  save: AutosaveState;
  /** "All sections complete", "Missing: subject line"; null while the save line says it all. */
  progress: string | null;
  /** Opens the review, or goes to the first thing that stops it. */
  onReview: () => void;
}) {
  return (
    // Opaque, and the canvas under it to the screen's edge: a white email scrolls past behind it.
    <div className="sticky bottom-0 z-30 mt-5 before:absolute before:inset-x-0 before:top-1/2 before:-bottom-4 before:bg-background md:before:-bottom-6">
      <div className="glass-panel relative flex flex-col gap-3 bg-glass-surface p-3 sm:flex-row sm:items-center sm:justify-between sm:pl-5">
        <p className="flex min-w-0 flex-col max-sm:px-2 max-sm:pt-1">
          {progress ? <span className="text-sm font-medium wrap-anywhere">{progress}</span> : null}
          <SaveLine state={save} />
        </p>
        <Button type="button" size="pill" className="shrink-0 max-sm:w-full" onClick={onReview}>
          Review and send
        </Button>
      </div>
    </div>
  );
}
