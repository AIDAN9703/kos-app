"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { Loader2 } from "lucide-react";

import { removeBoatBlockAction } from "@/features/availability/actions/blocks.actions";
import { blockKindLabel } from "@/features/boats/boat-presentation";
import type { BoatBlockRow } from "@/features/boats/boat-calendar.types";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";

/** "Mar 3, 9:00 AM – Mar 5, 5:00 PM", or "Mar 3 – Mar 5" for whole days, on the boat's clock. */
export function formatBlockRange(startsAt: Date, endsAt: Date, timezone: string): string {
  const time = (d: Date) => formatInTimeZone(d, timezone, "HH:mm");
  const wholeDays = time(startsAt) === "00:00" && time(endsAt) === "00:00";
  if (wholeDays) {
    const lastDay = new Date(endsAt.getTime() - 1);
    const from = formatInTimeZone(startsAt, timezone, "MMM d");
    const to = formatInTimeZone(lastDay, timezone, "MMM d");
    return from === to ? `${from}, all day` : `${from} – ${to}`;
  }
  const sameDay =
    formatInTimeZone(startsAt, timezone, "yyyy-MM-dd") === formatInTimeZone(endsAt, timezone, "yyyy-MM-dd");
  return sameDay
    ? `${formatInTimeZone(startsAt, timezone, "MMM d, h:mm a")} – ${formatInTimeZone(endsAt, timezone, "h:mm a")}`
    : `${formatInTimeZone(startsAt, timezone, "MMM d, h:mm a")} – ${formatInTimeZone(endsAt, timezone, "MMM d, h:mm a")}`;
}

/** The boat's blocks from today on, each with Remove (after a confirm in place). */
export function BoatBlocksList({ blocks, timezone }: { blocks: BoatBlockRow[]; timezone: string }) {
  if (blocks.length === 0) {
    return <p className="py-4 text-sm text-muted-foreground">No blocked dates ahead.</p>;
  }
  return (
    <ul className="space-y-2">
      {blocks.map((block) => (
        <BlockRow key={block.id} block={block} timezone={timezone} />
      ))}
    </ul>
  );
}

function BlockRow({ block, timezone }: { block: BoatBlockRow; timezone: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    startTransition(async () => {
      const result = await removeBoatBlockAction(block.id);
      if (result.success) {
        toast({ title: "Block removed" });
        router.refresh();
      } else {
        toast({ title: "Couldn't remove the block", description: result.error, variant: "destructive" });
        setConfirming(false);
      }
    });
  }

  return (
    <li className="flex items-start gap-3 rounded-2xl border border-glass-border bg-glass-inset p-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-glass-strong px-2 py-0.5 text-[11px] font-medium text-foreground/80">
            {blockKindLabel(block.kind)}
          </span>
          {block.createdByOwnerSide ? (
            <span className="text-[11px] text-muted-foreground">Set by the owner</span>
          ) : null}
        </div>
        <p className="mt-1 text-[13px] font-medium tabular-nums text-foreground">
          {formatBlockRange(block.startsAt, block.endsAt, timezone)}
        </p>
        {block.note ? <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{block.note}</p> : null}
      </div>
      <Button
        type="button"
        variant="glass"
        size="sm"
        className="h-8 shrink-0 rounded-full border-0 px-3 text-xs"
        onClick={remove}
        onBlur={() => !pending && setConfirming(false)}
        disabled={pending}
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : confirming ? "Remove?" : "Remove"}
      </Button>
    </li>
  );
}
