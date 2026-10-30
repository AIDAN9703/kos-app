"use client";

import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { AssignCaptainDialog, NudgeDialog } from "@/features/admin/dashboard/needs-you-dialogs";
import { assignInquiryAction, claimInquiryAction } from "@/features/inquiries/inquiries.actions";
import type { Lane } from "@/features/pipeline/domain/lanes";
import type { Party } from "@/features/pipeline/domain/next-move";
import { PAID_LABELS, type PaidState } from "@/features/pipeline/domain/row-words";
import type { NextCell, PipelineRow } from "@/features/pipeline/pipeline.types";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { assignTripAction, claimTripAction } from "../../trip.actions";
import { sendBalanceLinkAction, sendQuoteAction } from "../../trip.actions";
import { AnswerForOwnerDialog } from "../AnswerForOwnerDialog";
import { Money } from "../shared/Money";
import { TripRunnerProvider, useTripRunner } from "../trip-page/TripRunner";
import { AssignedCell, type StaffOption } from "./AssignedCell";

/**
 * Trips' table (PORTALS 9.2): Trip · Guest · Boat and when · Next · Total ·
 * Paid · KOS keeps (admins, can be hidden) · Assigned, at fixed widths so
 * the columns stay put from lane to lane. A row opens the trip or the lead;
 * the Next button does its job in place (a dialog) or opens where the job
 * is; Claim and Assign work from the row. On a phone each row is a block in
 * one panel: guest and ref, boat and when, then Next full width.
 */

/** Countdown chips: Owner pink, Guest sky; a broker waiting on an admin, amber. */
const PARTY_CHIP: Record<Party, string> = {
  owner: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
  guest: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  us: "bg-warning/15 text-warning ring-warning/30",
};

const PAID_DOT: Record<PaidState, string> = {
  UNPAID: "bg-muted-foreground",
  DEPOSIT: "bg-info",
  PAID: "bg-success",
  OVERDUE: "bg-destructive",
  REFUNDED: "bg-muted-foreground/60",
};

/**
 * The KOS keeps column's hide, remembered per viewer in this browser (a
 * convenience: it can come back empty, and then the column shows).
 */
const KEEPS_CHANGED = "kos:trips-hide-keeps";
const keepsKey = (viewerId: string) => `kos.trips.hideKosKeeps.${viewerId}`;

function subscribeKeeps(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(KEEPS_CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(KEEPS_CHANGED, onChange);
  };
}

function useHiddenKeeps(viewerId: string): [boolean, (hidden: boolean) => void] {
  const key = keepsKey(viewerId);
  const hidden = useSyncExternalStore(
    subscribeKeeps,
    () => {
      try {
        return window.localStorage.getItem(key) === "1";
      } catch {
        return false;
      }
    },
    () => false
  );
  const set = useCallback(
    (next: boolean) => {
      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* storage blocked: it lasts until the page reloads */
      }
      window.dispatchEvent(new Event(KEEPS_CHANGED));
    },
    [key]
  );
  return [hidden, set];
}

function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 max-w-full items-center truncate whitespace-nowrap rounded-full px-3 text-xs font-semibold ring-1 ring-inset",
        className
      )}
    >
      {children}
    </span>
  );
}

/** A row's gold next step: the panel row's pill (one gold per row, its next step). */
const GOLD = "max-w-full";

/** The Next cell: a gold verb (in place, or a page), a countdown chip, Ready, or nothing. */
function NextView({
  next,
  wide,
}: {
  next: NextCell;
  /** Full width (the phone card). */
  wide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const width = wide ? "w-full" : undefined;
  switch (next.kind) {
    case "none":
      return <span className="text-sm text-muted-foreground">{next.label ?? "—"}</span>;
    case "ready":
      return <Chip className="bg-success/15 text-success ring-success/30">{next.label}</Chip>;
    case "chip":
      return <Chip className={PARTY_CHIP[next.party]}>{next.label}</Chip>;
    case "link":
      return (
        <Button asChild size="pill-sm" className={cn(GOLD, width)}>
          <Link href={next.href} onClick={(e) => e.stopPropagation()}>
            <span className="truncate">{next.label}</span>
          </Link>
        </Button>
      );
    case "send":
      return <SendNow next={next} wide={wide} />;
    case "answer":
    case "captain":
    case "nudge":
      return (
        <span onClick={(e) => e.stopPropagation()} className={cn("inline-flex max-w-full", width)}>
          <Button
            type="button"
            size="pill-sm"
            aria-haspopup="dialog"
            className={cn(GOLD, width)}
            onClick={() => setOpen(true)}
          >
            <span className="truncate">{next.label}</span>
          </Button>
          {next.kind === "answer" ? (
            // The dialogs run through the trip runner, which refreshes the page.
            <AnswerForOwnerDialog target={next.target} open={open} onOpenChange={setOpen} />
          ) : next.kind === "nudge" ? (
            <NudgeDialog
              action={next.action}
              open={open}
              onOpenChange={setOpen}
              onDone={() => undefined}
            />
          ) : (
            <AssignCaptainDialog
              action={{
                do: "assign-captain",
                label: next.label,
                tripId: next.tripId,
                tripBoatId: next.tripBoatId,
                boatName: next.boatName,
              }}
              open={open}
              onOpenChange={setOpen}
              onDone={() => undefined}
            />
          )}
        </span>
      );
  }
}

/**
 * Send the quote (again) or the balance link, at once, as the trip page's
 * gold button does: by email, and by text when the guest agreed. A quote's
 * warnings (a boat outside its hours) are asked about first.
 */
function SendNow({ next, wide }: { next: Extract<NextCell, { kind: "send" }>; wide?: boolean }) {
  const run = useTripRunner();
  const [busy, setBusy] = useState(false);
  const channels = { email: next.email, sms: next.sms };
  async function send() {
    setBusy(true);
    await (next.send === "quote"
      ? run((ack) =>
          sendQuoteAction({ tripId: next.tripId, ...channels, acknowledgeWarnings: ack })
        )
      : run(() => sendBalanceLinkAction({ tripId: next.tripId, ...channels })));
    setBusy(false);
  }
  return (
    <span
      onClick={(e) => e.stopPropagation()}
      className={cn("inline-flex max-w-full", wide && "w-full")}
    >
      <Button
        type="button"
        size="pill-sm"
        className={cn(GOLD, wide && "w-full")}
        disabled={busy}
        onClick={() => void send()}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        <span className="truncate">{next.label}</span>
      </Button>
    </span>
  );
}

function PaidView({ paid }: { paid: PaidState | null }) {
  if (!paid) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap text-sm",
        paid === "OVERDUE" ? "font-semibold text-destructive" : "text-foreground"
      )}
    >
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", PAID_DOT[paid])} />
      {PAID_LABELS[paid]}
    </span>
  );
}

function TotalView({ row }: { row: PipelineRow }) {
  if (row.totalCents === null) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <span className="whitespace-nowrap text-sm">
      {row.budget ? <span className="mr-1.5 text-xs text-muted-foreground">Budget</span> : null}
      <Money
        cents={row.totalCents}
        showZeroCents={!row.budget}
        className="font-semibold text-foreground"
      />
    </span>
  );
}

const HEAD =
  "h-11 bg-glass-solid px-2 text-left text-xs font-medium text-muted-foreground first:pl-5 last:pr-5";
const CELL = "px-2 py-3 align-middle first:pl-5 last:pr-5";

/**
 * The columns' widths, fixed so nothing moves when the lane, the page or the
 * rows change. Guest and Next grow a little with the screen; Boat and when
 * takes the rest.
 */
const COLS = {
  trip: "w-[8rem]",
  guest: "w-[16%]",
  next: "w-[14%]",
  total: "w-[8rem]",
  paid: "w-[7rem]",
  keeps: "w-[8rem]",
  assigned: "w-[9.5rem]",
};

/** An empty lane: what's missing, and what puts something there. */
const LANE_EMPTY_STATE: Record<Lane, { title: string; line: string }> = {
  open: { title: "Nothing open", line: "New leads, quotes out and booked trips show here." },
  new: {
    title: "No new leads",
    line: "Leads and booking requests wait here until they're quoted.",
  },
  quoted: { title: "Nothing quoted", line: "Trips show here while their quote is out." },
  booked: {
    title: "Nothing booked",
    line: "Trips show here once they're reserved, until they sail.",
  },
  done: { title: "Nothing done yet", line: "Trips show here once they've sailed." },
  closed: { title: "Nothing closed", line: "Lost leads and trips, and cancelled ones, show here." },
};

export function TripsList({
  rows,
  lane,
  search,
  narrowed,
  viewerId,
  staff,
  canAssign,
  showKosKeeps,
}: {
  rows: PipelineRow[];
  lane: Lane | "all";
  search: string;
  /** What narrows the list (the Filters, whose): an empty one says so. */
  narrowed: { filters: boolean; scope: "mine" | "unassigned" | null };
  viewerId: string;
  /** Who a row can go to (admins); empty for brokers. */
  staff: StaffOption[];
  canAssign: boolean;
  showKosKeeps: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [keepsHidden, setKeepsHidden] = useHiddenKeeps(viewerId);
  const keeps = showKosKeeps && !keepsHidden;
  // Done and Closed trips have nothing left to claim, unless their Next still asks for something
  // (an overdue balance, a refund, the owner's pay).
  const settled = lane === "done" || lane === "closed";
  const claimable = (row: PipelineRow) => !settled || row.next.kind !== "none";

  async function run(
    key: string,
    action: () => Promise<{ success: boolean; message?: string; error?: string }>
  ) {
    setBusy(key);
    try {
      const result = await action();
      if (result.success) {
        toast({ title: result.message ?? "Saved" });
        router.refresh();
      } else {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      }
    } finally {
      setBusy(null);
    }
  }

  const assignedCell = (row: PipelineRow) => (
    <AssignedCell
      assigned={row.assigned}
      viewerId={viewerId}
      staff={staff}
      canAssign={canAssign}
      claimable={claimable(row)}
      busy={busy === row.key}
      onClaim={() =>
        run(row.key, () =>
          row.kind === "lead" ? claimInquiryAction(row.id) : claimTripAction(row.id)
        )
      }
      onAssign={(userId) =>
        run(row.key, () =>
          row.kind === "lead"
            ? assignInquiryAction(row.id, userId)
            : assignTripAction(row.id, userId)
        )
      }
    />
  );

  if (rows.length === 0) {
    // One empty state, in the panel the list would be in; the pager hides at 0.
    if (search) {
      return (
        <EmptyState title={`Nothing matches “${search}”`}>
          Try another name, KOS- number or email.
        </EmptyState>
      );
    }
    const empty = lane === "all" ? { title: "Nothing here", line: "" } : LANE_EMPTY_STATE[lane];
    const { filters, scope } = narrowed;
    // Only what's true: clearing the filters doesn't undo whose.
    const line = filters
      ? scope
        ? "Nothing here matches the filters."
        : "Nothing here matches the filters. Clear them to see everything."
      : scope === "mine"
        ? "Showing only yours."
        : scope === "unassigned"
          ? "Showing only unassigned ones."
          : empty.line;
    return <EmptyState title={empty.title}>{line}</EmptyState>;
  }

  return (
    <TripRunnerProvider>
      {/* Phones: one panel, a row per trip or lead (guest and ref, boat and when, then Next). */}
      <GlassPanel flush className="min-h-0 flex-1 md:hidden">
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {rows.map((row) => (
            <li
              key={row.key}
              onClick={() => router.push(row.href)}
              className="flex cursor-pointer flex-col gap-3 border-b border-glass-border px-5 py-4 transition-colors last:border-b-0 hover:bg-glass-inset"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-foreground">
                    {row.guestName}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    <Link
                      href={row.href}
                      onClick={(e) => e.stopPropagation()}
                      className="font-semibold text-foreground/90"
                    >
                      {row.ref}
                    </Link>
                    {` · ${row.source}`}
                  </p>
                </div>
                {/* No column headers on a phone: a bare "—" would read as a stray mark. */}
                {row.assigned || claimable(row) ? assignedCell(row) : null}
              </div>
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {row.title ?? "—"}
                  </p>
                  {row.detail ? (
                    <p className="truncate text-[13px] text-muted-foreground">{row.detail}</p>
                  ) : null}
                </div>
                <div className="shrink-0 text-right">
                  {row.totalCents !== null ? <TotalView row={row} /> : null}
                  {row.paid ? (
                    <div className="mt-0.5 flex justify-end">
                      <PaidView paid={row.paid} />
                    </div>
                  ) : null}
                </div>
              </div>
              {row.next.kind !== "none" ? (
                <div className="flex">
                  <NextView next={row.next} wide />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </GlassPanel>

      {/* From md: the table, scrolling inside its panel. */}
      <GlassPanel flush className="hidden min-h-0 flex-1 md:flex">
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[1040px] table-fixed caption-bottom text-sm">
            <colgroup>
              <col className={COLS.trip} />
              <col className={COLS.guest} />
              <col />
              <col className={COLS.next} />
              <col className={COLS.total} />
              <col className={COLS.paid} />
              {showKosKeeps ? <col className={COLS.keeps} /> : null}
              <col className={COLS.assigned} />
            </colgroup>
            {/* Opaque and above the rows' buttons. */}
            <thead className="sticky top-0 z-20 bg-glass-solid">
              <tr className="border-b border-glass-border">
                <th scope="col" className={HEAD}>
                  Trip
                </th>
                <th scope="col" className={HEAD}>
                  Guest
                </th>
                <th scope="col" className={HEAD}>
                  Boat and when
                </th>
                <th scope="col" className={HEAD}>
                  Next
                </th>
                <th scope="col" className={cn(HEAD, "text-right")}>
                  Total
                </th>
                {/* A wider gutter: Paid reads as its own column beside the right-aligned Total. */}
                <th scope="col" className={cn(HEAD, "pl-6")}>
                  Paid
                </th>
                {showKosKeeps ? (
                  <th scope="col" className={cn(HEAD, "text-right")}>
                    <span className="inline-flex items-center gap-1.5">
                      {keeps ? "KOS keeps" : null}
                      <Button
                        type="button"
                        variant="glass"
                        size="icon-round"
                        aria-label={keeps ? "Hide KOS keeps" : "Show KOS keeps"}
                        title={keeps ? "Hide KOS keeps" : "Show KOS keeps"}
                        onClick={() => setKeepsHidden(keeps)}
                      >
                        {keeps ? <EyeOff /> : <Eye />}
                      </Button>
                    </span>
                  </th>
                ) : null}
                <th scope="col" className={HEAD}>
                  Assigned
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  onClick={() => router.push(row.href)}
                  className="cursor-pointer border-b border-glass-border transition-colors last:border-b-0 hover:bg-glass-inset"
                >
                  <td className={CELL}>
                    {/* A real link, so it opens in a new tab. */}
                    <Link
                      href={row.href}
                      onClick={(e) => e.stopPropagation()}
                      className="font-semibold text-foreground hover:underline"
                    >
                      {row.ref}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">
                      {row.source}
                    </span>
                  </td>
                  <td className={CELL}>
                    <span
                      className="block truncate font-medium text-foreground"
                      title={row.guestName}
                    >
                      {row.guestName}
                    </span>
                  </td>
                  <td className={CELL}>
                    <span
                      className="block truncate font-semibold text-foreground"
                      title={row.title ?? undefined}
                    >
                      {row.title ?? "—"}
                    </span>
                    {row.detail ? (
                      <span
                        className="block truncate text-[13px] text-muted-foreground"
                        title={row.detail}
                      >
                        {row.detail}
                      </span>
                    ) : null}
                  </td>
                  <td className={CELL}>
                    <NextView next={row.next} />
                  </td>
                  <td className={cn(CELL, "text-right")}>
                    <TotalView row={row} />
                  </td>
                  <td className={cn(CELL, "pl-6")}>
                    <PaidView paid={row.paid} />
                  </td>
                  {showKosKeeps ? (
                    <td className={cn(CELL, "text-right")}>
                      {keeps ? (
                        // Nothing priced, nothing kept: "—", as Total says.
                        <Money
                          cents={row.totalCents === null ? null : row.kosKeepsCents}
                          className="text-sm text-foreground/85"
                        />
                      ) : null}
                    </td>
                  ) : null}
                  <td className={CELL}>{assignedCell(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassPanel>
    </TripRunnerProvider>
  );
}
