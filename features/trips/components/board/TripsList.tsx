"use client";

import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, Route } from "lucide-react";
import { AssignCaptainDialog, NudgeDialog } from "@/features/admin/dashboard/needs-you-dialogs";
import { assignInquiryAction, claimInquiryAction } from "@/features/inquiries/inquiries.actions";
import { LANE_EMPTY, type Lane } from "@/features/pipeline/domain/lanes";
import type { Party } from "@/features/pipeline/domain/next-move";
import { PAID_LABELS, type PaidState } from "@/features/pipeline/domain/row-words";
import type { NextCell, PipelineRow } from "@/features/pipeline/pipeline.types";
import { AdminEmptyState } from "@/shared/admin/components/AdminEmptyState";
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
 * Paid · KOS keeps (admins, can be hidden) · Assigned. A row opens the trip
 * or the lead; the Next button does its job in place (a dialog) or opens
 * where the job is; Claim and Assign work from the row. On a phone each row
 * is a card: guest and ref, boat and when, then Next full width.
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

const GOLD =
  "h-9 max-w-full rounded-full px-4 font-semibold shadow-[0_10px_28px_-12px_var(--primary)]";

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
      return <span className="text-sm text-muted-foreground">—</span>;
    case "ready":
      return <Chip className="bg-success/15 text-success ring-success/30">{next.label}</Chip>;
    case "chip":
      return <Chip className={PARTY_CHIP[next.party]}>{next.label}</Chip>;
    case "link":
      return (
        <Button asChild className={cn(GOLD, width)}>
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

export function TripsList({
  rows,
  lane,
  search,
  viewerId,
  staff,
  canAssign,
  showKosKeeps,
}: {
  rows: PipelineRow[];
  lane: Lane | "all";
  search: string;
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
    // A search miss says what to try; an empty lane is its one sentence (9.2).
    return search ? (
      <AdminEmptyState
        icon={Route}
        title={`Nothing matches '${search}'`}
        description="Try another name, KOS- number or email."
      />
    ) : (
      <p className="rounded-2xl bg-glass-inset px-4 py-6 text-sm text-muted-foreground">
        {lane === "all" ? "Nothing here." : LANE_EMPTY[lane]}
      </p>
    );
  }

  return (
    <TripRunnerProvider>
      {/* Phones: one card per row. */}
      <ul className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto md:hidden">
        {rows.map((row) => (
          <li
            key={row.key}
            onClick={() => router.push(row.href)}
            className="glass-panel flex cursor-pointer flex-col gap-3 p-4 transition-colors hover:bg-glass-inset"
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
              {assignedCell(row)}
            </div>
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{row.title ?? "—"}</p>
                {row.detail ? (
                  <p className="truncate text-[13px] text-muted-foreground">{row.detail}</p>
                ) : null}
              </div>
              <div className="shrink-0 text-right">
                <TotalView row={row} />
                {row.paid ? (
                  <div className="mt-0.5 flex justify-end">
                    <PaidView paid={row.paid} />
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex">
              <NextView next={row.next} wide />
            </div>
          </li>
        ))}
      </ul>

      {/* From md: the table. */}
      <div className="glass-panel hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex">
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[960px] caption-bottom text-sm">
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
                <th scope="col" className={HEAD}>
                  Paid
                </th>
                {showKosKeeps ? (
                  <th scope="col" className={cn(HEAD, "text-right")}>
                    <span className="inline-flex items-center gap-1.5">
                      {keeps ? "KOS keeps" : null}
                      <Button
                        type="button"
                        variant="glass"
                        size="icon"
                        className="size-8 rounded-full border-0 text-muted-foreground"
                        aria-label={keeps ? "Hide KOS keeps" : "Show KOS keeps"}
                        title={keeps ? "Hide KOS keeps" : "Show KOS keeps"}
                        onClick={() => setKeepsHidden(keeps)}
                      >
                        {keeps ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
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
                  <td className={cn(CELL, "w-[9.5rem]")}>
                    {/* A real link, so it opens in a new tab. */}
                    <Link
                      href={row.href}
                      onClick={(e) => e.stopPropagation()}
                      className="font-semibold text-foreground hover:underline"
                    >
                      {row.ref}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{row.source}</span>
                  </td>
                  <td className={cn(CELL, "max-w-[14rem]")}>
                    <span
                      className="block truncate font-medium text-foreground"
                      title={row.guestName}
                    >
                      {row.guestName}
                    </span>
                  </td>
                  <td className={cn(CELL, "max-w-[16rem]")}>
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
                  <td className={cn(CELL, "max-w-[17rem]")}>
                    <NextView next={row.next} />
                  </td>
                  <td className={cn(CELL, "text-right")}>
                    <TotalView row={row} />
                  </td>
                  <td className={CELL}>
                    <PaidView paid={row.paid} />
                  </td>
                  {showKosKeeps ? (
                    <td className={cn(CELL, "text-right")}>
                      {keeps ? (
                        <Money cents={row.kosKeepsCents} className="text-sm text-foreground/85" />
                      ) : null}
                    </td>
                  ) : null}
                  <td className={cn(CELL, "w-[9rem]")}>{assignedCell(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </TripRunnerProvider>
  );
}
