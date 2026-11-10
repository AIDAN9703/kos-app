import { Fragment } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import {
  charterStatus,
  guestsLabel,
  ownerDay,
  payoutAmount,
  tripTimeRange,
} from "../owner-presentation";
import type { OwnerCharter } from "../owner.types";
import { ToneChip } from "./ToneChip";

/**
 * Charters on the owner's boats, as rows inside a flush panel: date, time,
 * boat, the guest's name, guests and occasion. Every row opens its charter
 * page, which has the guest's email and phone and the trip price (A2).
 * `showMoney`: the Owner role sees what each one pays. An empty list is the
 * caller's EmptyState.
 */
export function CharterList({
  charters,
  hideBoat = false,
  showMoney,
  now = new Date(),
}: {
  charters: OwnerCharter[];
  /** Show the date instead of the boat name (on a single boat's page). */
  hideBoat?: boolean;
  showMoney: boolean;
  now?: Date;
}) {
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
              <span className="w-12 shrink-0 rounded-xl bg-glass-strong py-1.5 text-center">
                <span className="block text-xs font-medium text-muted-foreground">
                  {formatBoatLocal(c.startsAt, c.timezone, "MMM")}
                </span>
                <span className="block text-lg leading-tight font-semibold text-foreground tabular-nums">
                  {formatBoatLocal(c.startsAt, c.timezone, "d")}
                </span>
              </span>

              <span className="min-w-0 flex-1">
                <span className="block font-medium text-foreground sm:truncate">
                  {hideBoat ? ownerDay(c.startsAt, c.timezone, now) : c.boatName}
                </span>
                <span className="block text-sm text-muted-foreground sm:truncate">
                  {/* Each part keeps to one line on a phone, so "1 guest" never splits. */}
                  {[
                    // The weekday, and the year when it isn't this one.
                    hideBoat
                      ? null
                      : formatBoatLocal(
                          c.startsAt,
                          c.timezone,
                          formatBoatLocal(c.startsAt, c.timezone, "yyyy") ===
                            formatBoatLocal(now, c.timezone, "yyyy")
                            ? "EEE"
                            : "EEE, yyyy"
                        ),
                    tripTimeRange(c),
                    c.guestName,
                    guestsLabel(c.guests),
                    c.occasion,
                  ]
                    .filter(Boolean)
                    .map((part, i) => (
                      // The dot leads its part, so a wrapped line never ends on "·".
                      <Fragment key={i}>
                        {i > 0 ? " " : null}
                        <span className="whitespace-nowrap">
                          {i > 0 ? "· " : null}
                          {part}
                        </span>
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
