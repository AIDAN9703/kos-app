"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { setOwnerPayAction } from "@/features/trips/trip.actions";
import { formatCents } from "@/shared/money/cents";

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
}: {
  tripId: string;
  tripBoatId: string;
  cents: number;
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
    <Button type="button" size="pill" onClick={() => void use()} disabled={busy}>
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      Use {formatCents(cents, { showZeroCents: false })}
    </Button>
  );
}
