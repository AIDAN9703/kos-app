"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, Check, Loader2, RotateCw, Ship } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { formatCents } from "@/shared/money/cents";
import { cn } from "@/shared/lib/utils/general-utils";
import type { StaffPortal } from "@/features/trips/staff-portal";
import { findFreeBoatsAction } from "../actions/free-boats.actions";
import { OWNER_APPROVAL_LABELS, type ApprovalKind } from "../domain/free-boats";
import {
  dateLabel,
  formatSlotLength,
  formatStartMinute,
  shortClockLabel,
  slotLengthLabel,
  slotRangeLabel,
} from "../domain/slot";
import type { BusyBoatCard, FreeBoatCard, FreeBoatsResult, SlotQuery } from "../fleet.types";
import { plural } from "@/shared/lib/utils/plural";

/**
 * Find a free boat's answer (PORTALS 9.4, 9.5): the free boats, best fit
 * first, each with its all-in price for the length, what KOS keeps on an
 * owner's boat (admins) and whether the owner is asked; KOS's own boats say
 * "KOS fleet" quietly in their specs. "Show busy boats" greys in the rest
 * with why. The Calendar, the composer and the lead face all draw it; each
 * says what a card does (a link, or picking it).
 */

export type FreeBoatsState =
  | { status: "idle" }
  | { status: "loading"; result: FreeBoatsResult | null }
  | { status: "error"; message: string }
  | { status: "ready"; result: FreeBoatsResult };

/** The query as the door takes it. */
function toRaw(q: SlotQuery) {
  return {
    date: q.date,
    start: formatStartMinute(q.startMinute),
    length: formatSlotLength(q.length),
    guests: q.guests,
    regionId: q.regionId,
    ownerAccountId: q.ownerAccountId ?? null,
    size: q.size ?? null,
  };
}

/**
 * Asks the door whenever the query changes (a moment after typing stops); null
 * asks nothing. `portal` is the page's: the broker portal's answer is a broker's.
 */
export function useFreeBoats(
  query: SlotQuery | null,
  portal: StaffPortal = "admin"
): {
  state: FreeBoatsState;
  retry: () => void;
} {
  const key = query ? JSON.stringify(toRaw(query)) : null;
  const [answer, setAnswer] = useState<{ key: string; state: FreeBoatsState } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    const t = setTimeout(() => {
      findFreeBoatsAction(JSON.parse(key), portal)
        .then((r) => {
          if (!live) return;
          setAnswer({
            key,
            state:
              r.success && r.data
                ? { status: "ready", result: r.data }
                : { status: "error", message: r.error ?? "Couldn't find free boats." },
          });
        })
        .catch(() => {
          if (live)
            setAnswer({ key, state: { status: "error", message: "Couldn't find free boats." } });
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key, attempt, portal]);

  let state: FreeBoatsState;
  if (key === null) state = { status: "idle" };
  else if (answer?.key === key) state = answer.state;
  else
    state = {
      status: "loading",
      result: answer?.state.status === "ready" ? answer.state.result : null,
    };
  return { state, retry: () => setAttempt((n) => n + 1) };
}

const APPROVAL_TONES: Record<ApprovalKind, string> = {
  asks: "bg-info-soft text-info ring-info/40",
  fleet: "bg-glass-strong text-foreground/85 ring-glass-border",
};

export function ApprovalChip({ approval }: { approval: ApprovalKind }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        APPROVAL_TONES[approval]
      )}
    >
      {OWNER_APPROVAL_LABELS[approval]}
    </span>
  );
}

/** A boat's photo, or a ship when it has none. */
export function BoatThumb({
  image,
  className,
  sizes,
}: {
  image: string | null;
  className?: string;
  sizes: string;
}) {
  return (
    <span className={cn("relative block shrink-0 overflow-hidden bg-glass-strong", className)}>
      {image ? (
        <Image src={image} alt="" fill sizes={sizes} className="object-cover" />
      ) : (
        <span className="grid size-full place-items-center">
          <Ship className="size-5 text-muted-foreground" aria-hidden />
        </span>
      )}
    </span>
  );
}

/** "Azimut 55 · 12 seats", and "KOS fleet" on KOS's own boats (a word, not a chip: the name gets the width). */
function specs(b: FreeBoatCard | BusyBoatCard): string {
  return [
    b.model,
    `${b.capacity} seats`,
    b.approval === "fleet" ? OWNER_APPROVAL_LABELS.fleet : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The owner's say, as a chip: KOS's own boats have none (their specs say "KOS fleet"). */
function OwnerSay({ approval }: { approval: ApprovalKind }) {
  return approval === "fleet" ? null : <ApprovalChip approval={approval} />;
}

/**
 * "KOS keeps $376.11 · 12.4%" on an owner's boat; amber when it's under 8%.
 * Not on KOS's own boats, where it's the price less the fee and says nothing new.
 */
function Keeps({ boat, canSeeEconomics }: { boat: FreeBoatCard; canSeeEconomics: boolean }) {
  const q = boat.quote;
  if (!canSeeEconomics || !q || boat.ownerIsHouse) return null;
  if (q.kosKeepsCents === null) {
    return <p className="text-xs text-muted-foreground">No owner net on this rate</p>;
  }
  return (
    <p
      className={cn("text-xs tabular-nums", q.lowMargin ? "text-warning" : "text-muted-foreground")}
    >
      KOS keeps{" "}
      <span className={cn("font-semibold", q.lowMargin ? "text-warning" : "text-foreground")}>
        {formatCents(q.kosKeepsCents)}
      </span>
      {q.keepsPercent ? ` · ${q.keepsPercent}` : null}
    </p>
  );
}

/** The price for the slot, or what to do when there's no rate for it. */
function Price({
  boat,
  length,
  canSeeEconomics,
  className = "text-xl",
}: {
  boat: FreeBoatCard;
  length: string;
  canSeeEconomics: boolean;
  /** Its size: text-xl on a card, smaller in a row. */
  className?: string;
}) {
  if (!boat.quote) {
    return (
      <p className="text-xs text-warning">
        No rate for {length}.{" "}
        {canSeeEconomics ? (
          <Link
            href={`/admin/boats/${boat.boatId}`}
            className="font-semibold text-foreground underline-offset-4 hover:underline"
          >
            Set them on the boat
          </Link>
        ) : null}
      </p>
    );
  }
  return (
    <p className={cn("font-semibold leading-tight tracking-tight tabular-nums", className)}>
      {formatCents(boat.quote.allInCents)}
      <span className="ml-1.5 text-xs font-medium text-muted-foreground">all-in</span>
    </p>
  );
}

type FreeBoatsAction =
  | {
      kind: "link";
      label: string;
      href: (boat: FreeBoatCard) => string;
      /** Glass by default: a button on every row; gold only where one row's action is the page's next step. */
      tone?: "gold" | "glass";
    }
  | { kind: "pick"; picked: readonly string[]; onPick: (boat: FreeBoatCard) => void }
  /** Rows to read only: for a role that doesn't start trips (Finance on the Calendar). */
  | { kind: "none" };

function RowCard({
  boat,
  action,
  length,
  canSeeEconomics,
}: {
  boat: FreeBoatCard;
  action: Extract<FreeBoatsAction, { kind: "link" }> | null;
  length: string;
  canSeeEconomics: boolean;
}) {
  const gold = action?.tone === "gold";
  return (
    <li className="min-w-0 border-t border-glass-border py-1.5">
      <div className="-mx-2 flex min-w-0 gap-3.5 rounded-xl px-2 py-2 transition-colors hover:bg-glass-inset">
        <BoatThumb image={boat.image} sizes="80px" className="size-16 rounded-xl sm:size-20" />
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {canSeeEconomics ? (
                <Link
                  href={`/admin/boats/${boat.boatId}`}
                  className="block truncate text-[15px] font-semibold text-foreground hover:text-primary-strong"
                >
                  {boat.name}
                </Link>
              ) : (
                <p className="truncate text-[15px] font-semibold">{boat.name}</p>
              )}
              <p className="truncate text-xs text-muted-foreground">{specs(boat)}</p>
            </div>
            <OwnerSay approval={boat.approval} />
          </div>
          <div className="flex flex-wrap items-end justify-between gap-2.5">
            <div className="min-w-0">
              <Price
                boat={boat}
                length={length}
                canSeeEconomics={canSeeEconomics}
                className="text-lg"
              />
              <Keeps boat={boat} canSeeEconomics={canSeeEconomics} />
            </div>
            {action ? (
              <Button asChild variant={gold ? "default" : "glass"} size="pill-sm">
                <Link href={action.href(boat)}>{action.label}</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

function PickCard({
  boat,
  picked,
  onPick,
  length,
  canSeeEconomics,
}: {
  boat: FreeBoatCard;
  picked: boolean;
  onPick: () => void;
  length: string;
  canSeeEconomics: boolean;
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        role="radio"
        aria-checked={picked}
        onClick={onPick}
        className={cn(
          "relative flex size-full flex-col overflow-hidden rounded-[18px] border bg-glass-inset text-left transition-colors hover:bg-glass-strong",
          picked ? "border-primary shadow-[0_0_0_1px_var(--primary)]" : "border-glass-border"
        )}
      >
        <BoatThumb
          image={boat.image}
          sizes="(max-width: 640px) 100vw, 260px"
          className="h-28 w-full"
        />
        {picked ? (
          <span className="absolute left-3 top-3 inline-flex h-6 items-center gap-1 rounded-full bg-background/80 px-2.5 text-xs font-semibold text-primary-strong ring-1 ring-inset ring-primary/60">
            <Check className="size-3.5" aria-hidden />
            Picked
          </span>
        ) : null}
        <span className="flex flex-1 flex-col gap-2.5 p-3.5">
          <span className="flex items-start justify-between gap-2">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold">{boat.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{specs(boat)}</span>
            </span>
            <OwnerSay approval={boat.approval} />
          </span>
          <span className="mt-auto block">
            <Price boat={boat} length={length} canSeeEconomics={canSeeEconomics} />
            <Keeps boat={boat} canSeeEconomics={canSeeEconomics} />
          </span>
        </span>
      </button>
    </li>
  );
}

function BusyRow({ boat }: { boat: BusyBoatCard }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-3 border-t border-glass-border py-2.5 text-muted-foreground">
      <BoatThumb
        image={boat.image}
        sizes="40px"
        className="size-10 rounded-xl opacity-50 grayscale"
      />
      <span className="min-w-0 flex-1 truncate text-sm">
        <span className="font-semibold text-foreground/70">{boat.name}</span> · {specs(boat)}
      </span>
      <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-glass-strong px-2.5 text-xs font-semibold text-foreground/75 ring-1 ring-inset ring-glass-border">
        {boat.reason}
      </span>
    </li>
  );
}

/** "No boat is free for 12 guests on Sat, Nov 21, 10 AM–2 PM.", and the next time something is. */
function NothingFree({
  result,
  onTry,
  onShowBusy,
}: {
  result: FreeBoatsResult;
  onTry?: (minute: number) => void;
  onShowBusy: (() => void) | null;
}) {
  const q = result.query;
  // A narrow panel wraps between the day and the times, not inside "Oct 24".
  const when = (
    <>
      <span className="whitespace-nowrap">{dateLabel(q.date)},</span>{" "}
      <span className="whitespace-nowrap">{slotRangeLabel(q.startMinute, q.length)}</span>
    </>
  );
  if (result.busy.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No live boat here takes {plural(q.guests, "guest")}.
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-[15px] font-semibold">
        No boat is free for {plural(q.guests, "guest")} on {when}.
      </p>
      {result.next ? (
        <p className="text-sm text-muted-foreground">
          {result.next.freeCount === 1 ? "1 boat is" : `${result.next.freeCount} boats are`} free at{" "}
          {shortClockLabel(result.next.startMinute)}.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {result.next && onTry ? (
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            onClick={() => onTry(result.next!.startMinute)}
          >
            Try {slotRangeLabel(result.next.startMinute, q.length)}
          </Button>
        ) : null}
        {onShowBusy ? (
          <Button type="button" variant="glass" size="pill-sm" onClick={onShowBusy}>
            Show busy boats
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function FreeBoats({
  state,
  onRetry,
  action,
  layout,
  columns = 3,
  limit,
  onTry,
  idle,
}: {
  state: FreeBoatsState;
  onRetry: () => void;
  action: FreeBoatsAction;
  /** Rows (photo beside: Calendar, lead face) or cards (photo on top: the composer). */
  layout: "rows" | "cards";
  /** Rows across at their widest: 3 full width (the Calendar), 2 in a column beside a rail (the lead face). */
  columns?: 2 | 3;
  /** Show this many free boats at first, then "Show all" (the lead face and the Calendar show 6). */
  limit?: number;
  /** "Try 2–6 PM": move the slot to the next start with a free boat. */
  onTry?: (minute: number) => void;
  /** What to say before there's a slot to ask about. */
  idle?: ReactNode;
}) {
  const [showBusy, setShowBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  if (state.status === "idle") return idle ? <>{idle}</> : null;
  if (state.status === "error") {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-destructive">{state.message}</span>
        <Button type="button" variant="glass" size="pill-sm" onClick={onRetry}>
          <RotateCw className="size-3.5" />
          Retry
        </Button>
      </div>
    );
  }
  const result = state.result;
  if (!result) {
    return (
      <div role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Finding free boats
      </div>
    );
  }

  const length = slotLengthLabel(result.query.length, "long").toLowerCase();
  const shown = limit && !showAll ? result.free.slice(0, limit) : result.free;
  const more = result.free.length - shown.length;
  const loading = state.status === "loading";

  return (
    <div
      className={cn("flex flex-col gap-3.5 transition-opacity", loading && "opacity-60")}
      aria-busy={loading}
    >
      {result.free.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-baseline gap-3">
              <span className="text-[15px] font-semibold">
                {plural(result.free.length, "boat")} free
              </span>
              <span className="text-[13px] text-muted-foreground">Best fit first</span>
            </p>
            {result.busy.length > 0 ? (
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                aria-expanded={showBusy}
                onClick={() => setShowBusy((s) => !s)}
              >
                {showBusy ? "Hide busy boats" : `Show ${plural(result.busy.length, "busy boat")}`}
                <ChevronDown
                  className={cn("size-4 transition-transform", showBusy && "rotate-180")}
                />
              </Button>
            ) : null}
          </div>
          <ul
            role={action.kind === "pick" ? "radiogroup" : undefined}
            aria-label="Free boats"
            className={cn(
              "grid grid-cols-1",
              // Link rows are hairline rows; picks are cards.
              action.kind === "pick" ? "gap-3" : "gap-x-6",
              layout === "cards"
                ? "sm:grid-cols-2 min-[1400px]:grid-cols-3"
                : columns === 2
                  ? "md:grid-cols-2"
                  : "xl:grid-cols-3"
            )}
          >
            {shown.map((boat) =>
              action.kind !== "pick" ? (
                <RowCard
                  key={boat.boatId}
                  boat={boat}
                  action={action.kind === "link" ? action : null}
                  length={length}
                  canSeeEconomics={result.canSeeEconomics}
                />
              ) : (
                <PickCard
                  key={boat.boatId}
                  boat={boat}
                  picked={action.picked.includes(boat.boatId)}
                  onPick={() => action.onPick(boat)}
                  length={length}
                  canSeeEconomics={result.canSeeEconomics}
                />
              )
            )}
          </ul>
          {more > 0 ? (
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
              className="self-start"
              onClick={() => setShowAll(true)}
            >
              Show all {result.free.length} free
            </Button>
          ) : null}
        </>
      ) : (
        <NothingFree
          result={result}
          onTry={onTry}
          onShowBusy={result.busy.length > 0 && !showBusy ? () => setShowBusy(true) : null}
        />
      )}
      {showBusy && result.busy.length > 0 ? (
        <ul aria-label="Busy boats" className="flex flex-col">
          {result.busy.map((boat) => (
            <BusyRow key={boat.boatId} boat={boat} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
