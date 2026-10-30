"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/shared/components/ui/button";

/**
 * Copies the guest's trip link, where they pay what's left (the trip page's
 * "Copy the guest's trip link"), to paste into a text or an email.
 */
export function CopyTripLinkButton({ tripId, className }: { tripId: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/profile/trips/${tripId}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <Button
      type="button"
      variant="glass"
      size="pill"
      onClick={() => void copy()}
      className={className}
    >
      {copied ? <Check className="text-success" /> : <Copy />}
      {copied ? "Copied" : "Copy pay link"}
    </Button>
  );
}
