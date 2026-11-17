"use client";

import { useState } from "react";
import { Heart, Share } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Share and Save, across from the boat's name. Share copies the page's link.
 * Save only fills the heart for now: nothing is kept, so it's empty again
 * after a reload.
 */
export function BoatActions() {
  const { toast } = useToast();
  const [saved, setSaved] = useState(false);

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast({ title: "Link copied" });
    } catch {
      toast({ title: "Couldn't copy the link", description: "Copy it from the address bar." });
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-4">
      <Button variant="link" size="sm" onClick={share}>
        <Share aria-hidden />
        Share
      </Button>
      <Button variant="link" size="sm" aria-pressed={saved} onClick={() => setSaved(!saved)}>
        <Heart aria-hidden className={cn(saved && "fill-destructive text-destructive")} />
        {saved ? "Saved" : "Save"}
      </Button>
    </div>
  );
}
