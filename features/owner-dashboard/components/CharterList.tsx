import { Fragment } from "react";
import Link from "next/link";
import { CalendarDays, ChevronRight } from "lucide-react";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { charterStatus, guestsLabel, payoutAmount, tripTimeRange } from "../owner-presentation";
import type { OwnerCharter } from "../owner.types";
import { EmptyNote } from "./EmptyNote";
import { ToneChip } from "./ToneChip";

/**
 * Charters on the owner's boats, as rows inside a glass panel: date, time,
 * boat, guests and occasion. Every row opens its charter page. No guest
 * details, by design (Luke #12). `showMoney`: the Owner role sees what each
 * one pays.
 */
export function CharterList({
  charters,
  hideBoat = false,
  empty,
  showMoney,
}: {
  charters: OwnerCharter[];
  /** Show the date instead of the boat name (on a single boat's page). */
  hideBoat?: boolean;
  empty: string;
  showMoney: boolean;
}) {
  if (charters.length === 0) {
    return <EmptyNote icon={CalendarDays}>{empty}</EmptyNote>;
  }

  const now = new Date();
  return (
    <ul className="divide-y divide-glass-border">
      {charters.map((c) => {
        const status = charterStatus(c, now);
        const amount = showMoney && c.status !== "REQUEST" ? payoutAmount(c) : null;
        return (
          <li key={c.id}>
            <Link
              href={`/owner/charters/${c.id}`}
              className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-glass-inset sm:gap-4 sm:px-5"
            >
              <span className="w-12 shrink-0 rounded-2xl bg-glass-inset py-1.5 text-center ring-1 ring-glass-border ring-inset">
                <span className="block text-xs font-medium text-muted-foreground">
                  {formatBoatLocal(c.startsAt, c.timezone, "MMM")}
                </span>
                <span className="block text-lg leading-tight font-semibold text-foreground tabular-nums">
                  {formatBoatLocal(c.startsAt, c.timezone, "d")}
                </span>
              </span>

              <span className="min-w-0 flex-1">
                <span className="block font-medium text-foreground sm:truncate">
                  {hideBoat ? formatBoatLocal(c.startsAt, c.timezone, "EEEE, MMMM d") : c.boatName}
                </span>
                <span className="block text-sm text-muted-foreground sm:truncate">
                  {/* Each part keeps to one line on a phone, so "1 guest" never splits. */}
                  {[
                    hideBoat ? null : formatBoatLocal(c.startsAt, c.timezone, "EEE"),
                    tripTimeRange(c),
                    guestsLabel(c.guests),
                    c.occasion,
                  ]
                    .filter(Boolean)
                    .map((part, i) => (
                      <Fragment key={i}>
                        {i > 0 ? " · " : null}
                        <span className="whitespace-nowrap">{part}</span>
                      </Fragment>
                    ))}
                </span>
                {/* On a phone the chip and the amount share a line under the words, so nothing gets cut off. */}
                <span className="flex items-center justify-between gap-2 pt-1.5 sm:hidden">
                  <ToneChip tone={status.tone}>{status.label}</ToneChip>
                  {amount ? (
                    <span className="font-semibold text-foreground tabular-nums">{amount}</span>
                  ) : null}
                </span>
              </span>

              <ToneChip tone={status.tone} className="hidden sm:inline-flex">
                {status.label}
              </ToneChip>
              {amount ? (
                <span className="hidden w-20 shrink-0 text-right font-semibold text-foreground tabular-nums sm:block">
                  {amount}
                </span>
              ) : null}
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
