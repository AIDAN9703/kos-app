"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { sendBalanceLinkAction } from "@/features/trips/trip.actions";

/**
 * Send the balance link from To collect, as the trip page, Trips and Needs
 * you do: the guest's trip link to pay what's left, by email and, when they
 * agreed to texts, by text. One click, no dialog.
 */
export function SendBalanceLinkButton({
  tripId,
  channels,
  className,
}: {
  tripId: string;
  channels: { email: boolean; sms: boolean };
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    const result = await sendBalanceLinkAction({ tripId, ...channels });
    setBusy(false);
    if (!result.success) {
      toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      return;
    }
    toast({ title: result.message ?? "Balance link sent." });
    router.refresh();
  }

  return (
    <Button
      type="button"
      onClick={() => void send()}
      disabled={busy}
      className={cn("h-10 rounded-full px-5 font-semibold", className)}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      Send link
    </Button>
  );
}
