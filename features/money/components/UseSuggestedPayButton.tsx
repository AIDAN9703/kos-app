"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency, formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { setOwnerPayAction } from "@/features/trips/trip.actions";

/**
 * Use $480: takes the suggested owner pay after a cancellation, a dropped
 * boat or a refund before the trip (rule 9.3), in place, as the trip page's
 * owner pay dialog would save it. The row then moves on: to Send by Zelle,
 * or going automatically.
 */
export function UseSuggestedPayButton({
  tripId,
  tripBoatId,
  cents,
  className,
}: {
  tripId: string;
  tripBoatId: string;
  cents: number;
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function use() {
    setBusy(true);
    const result = await setOwnerPayAction(tripId, {
      tripBoatId,
      ownerPayCents: cents,
      note: "Suggested owner pay, from Money",
    });
    setBusy(false);
    if (!result.success) {
      toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      return;
    }
    toast({ title: result.message ?? "Owner pay saved." });
    router.refresh();
  }

  return (
    <Button
      type="button"
      onClick={() => void use()}
      disabled={busy}
      className={cn("h-10 rounded-full px-5 font-semibold", className)}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      Use {cents % 100 === 0 ? formatCentsAsWholeDollars(cents) : formatCentsAsCurrency(cents)}
    </Button>
  );
}
