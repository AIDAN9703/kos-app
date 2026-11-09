"use client";

import { useState } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";

/** Opens the Stripe customer portal, where the guest manages their saved cards. */
export function BillingPortalButton() {
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  const open = async () => {
    setLoading(true);
    let message = "Please try again in a moment.";
    try {
      const res = await fetch("/api/stripe/portal", { method: "POST" });
      const data = (await res.json()) as { url?: string; error?: string };
      if (res.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      if (data.error) message = data.error;
    } catch {
      // The default message stands.
    }
    setLoading(false);
    toast({ title: "Couldn't open payments", description: message, variant: "destructive" });
  };

  return (
    <Button type="button" variant="soft" size="sm" onClick={open} disabled={loading}>
      {loading ? <Loader2 className="animate-spin" /> : <CreditCard />}
      Manage cards
    </Button>
  );
}
