import Link from "next/link";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { ownerDay } from "../owner-presentation";
import { payoutHow, type PayoutMethodNow } from "../payout-words";

/**
 * The Overview rail's next payout (the Owner role): what the next payout day
 * pays in all, in green like "Your earnings" on the site, the day, and how
 * it's sent. Hidden while nothing is waiting to be paid; Earnings has the rest.
 */
export function NextPayoutPanel({
  next,
  how,
  now,
}: {
  next: { amountCents: number; on: Date; timezone: string } | null;
  how: PayoutMethodNow;
  now: Date;
}) {
  if (!next) return null;
  return (
    <GlassPanel
      title="Next payout"
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href="/owner/earnings">Earnings</Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-1">
        <p className="text-4xl leading-tight font-bold tracking-tight text-success tabular-nums">
          {formatCentsAsWholeDollars(next.amountCents)}
        </p>
        <p className="text-[15px] font-medium text-foreground">
          {ownerDay(next.on, next.timezone, now)}
        </p>
        <p className="text-[13px] text-muted-foreground">{payoutHow(how)}</p>
      </div>
    </GlassPanel>
  );
}
