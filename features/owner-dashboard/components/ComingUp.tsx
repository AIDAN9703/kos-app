import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { charterParty, charterWhen } from "../owner-charter-page";
import { charterStatus, tripTimeRange } from "../owner-presentation";
import type { OwnerCharter } from "../owner.types";
import { ToneChip } from "./ToneChip";

/**
 * Coming up (PORTALS 9.10): the next charter featured, then three rows.
 * Every one opens its charter page. No money: that lives on Earnings.
 */
export function ComingUp({ charters, className }: { charters: OwnerCharter[]; className?: string }) {
  const [next, ...rest] = charters;
  return (
    <GlassPanel
      title="Coming up"
      className={className}
      aside={
        charters.length > 0 ? (
          <Link
            href="/owner/charters"
            className="flex h-8 items-center rounded-full border border-glass-border bg-glass-strong px-3.5 text-xs font-semibold text-foreground transition-[filter] hover:brightness-125"
          >
            All charters
          </Link>
        ) : null
      }
    >
      {next ? (
        <>
          <Link
            href={`/owner/charters/${next.id}`}
            className="group flex flex-col gap-2.5 rounded-2xl border border-glass-border bg-glass-inset p-4 transition-[filter] hover:brightness-125"
          >
            <span className="flex flex-col gap-0.5">
              <span className="text-base font-semibold text-foreground">
                {charterWhen({ startsAt: next.startsAt, endsAt: next.endsAt, timezone: next.timezone })}
              </span>
              <span className="text-sm text-muted-foreground">
                {next.boatName} · {charterParty({ guestCount: next.guests, occasion: next.occasion })}
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <ToneChip tone={charterStatus(next).tone}>{charterStatus(next).label}</ToneChip>
              <ChevronRight aria-hidden className="ml-auto size-4 text-muted-foreground" />
            </span>
          </Link>
          {rest.length > 0 ? (
            <ul className="flex flex-col divide-y divide-glass-border">
              {rest.slice(0, 3).map((c) => {
                const status = charterStatus(c);
                return (
                  <li key={c.id} className="relative flex flex-col gap-0.5 px-1 py-2.5">
                    <span className="flex items-center justify-between gap-3">
                      <Link
                        href={`/owner/charters/${c.id}`}
                        className="font-semibold text-foreground after:absolute after:inset-0 hover:underline"
                      >
                        {formatBoatLocal(c.startsAt, c.timezone, "EEE MMM d")} · {c.boatName}
                      </Link>
                      <ToneChip tone={status.tone}>{status.label}</ToneChip>
                    </span>
                    <span className="text-[13px] text-muted-foreground">
                      {tripTimeRange(c)} · {charterParty({ guestCount: c.guests, occasion: c.occasion })}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">Your first charter will show here.</p>
      )}
    </GlassPanel>
  );
}
