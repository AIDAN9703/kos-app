import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { charterParty } from "../owner-charter-page";
import { charterStatus, ownerDay, tripTimeRange } from "../owner-presentation";
import type { OwnerCharter } from "../owner.types";
import { ToneChip } from "./ToneChip";

/**
 * Coming up (PORTALS 9.10): the next four charters, one row each, every one
 * opening its charter page. No money: that lives on Earnings. Hidden while
 * there are none, since the Overview's hero already says so.
 */
export function ComingUp({
  charters,
  now,
  className,
}: {
  charters: OwnerCharter[];
  now: Date;
  className?: string;
}) {
  if (charters.length === 0) return null;
  return (
    <GlassPanel
      title="Coming up"
      className={className}
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href="/owner/charters?view=upcoming">All charters</Link>
        </Button>
      }
    >
      <ul className="-mx-2 -my-1 flex flex-col">
        {charters.slice(0, 4).map((c) => {
          const status = charterStatus(c, now);
          return (
            <li key={c.id} className="border-b border-glass-border last:border-b-0">
              <Link
                href={`/owner/charters/${c.id}`}
                className="group flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-glass-inset"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-semibold text-foreground">
                    {ownerDay(c.startsAt, c.timezone, now)} · {c.boatName}
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {tripTimeRange(c)} ·{" "}
                    {charterParty({ guestCount: c.guests, occasion: c.occasion })}
                  </span>
                  {/* On a phone the chip goes under the words, so the date and boat get the width. */}
                  <ToneChip tone={status.tone} className="mt-1 self-start sm:hidden">
                    {status.label}
                  </ToneChip>
                </span>
                <ToneChip tone={status.tone} className="hidden sm:inline-flex">
                  {status.label}
                </ToneChip>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </GlassPanel>
  );
}
