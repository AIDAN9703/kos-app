"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2 } from "lucide-react";

import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import type { BoatFeedLink, ExternalCalendarRow } from "@/features/boats/boat-calendar.types";
import { BoatExternalCalendarSettings } from "@/features/boats/components/admin/BoatExternalCalendarSettings";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";

/** The boat's export link: busy times only. A new link retires every one handed out before. */
function ExportSection({ boatId, feed }: { boatId: string; feed: BoatFeedLink }) {
  const router = useRouter();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  async function copy() {
    if (!feed.url) return;
    try {
      await navigator.clipboard.writeText(feed.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  }

  function replaceLink() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    startTransition(async () => {
      const result = await saveBoatBookingSettingsAction({ boatId, patch: { feedTokenVersion: feed.version + 1 } });
      setConfirming(false);
      if (result.success) {
        toast({ title: "New link made", description: "The old link stops working. Share this one instead." });
        router.refresh();
      } else {
        toast({ title: "Couldn't make a new link", description: result.error, variant: "destructive" });
      }
    });
  }

  if (feed.error) return <p className="text-sm text-warning">{feed.error}</p>;
  if (!feed.url) return null;

  return (
    <div className="space-y-2">
      <div className="flex min-w-0 items-center gap-2">
        <Input
          readOnly
          value={feed.url}
          className="h-9 min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
          onFocus={(e) => e.target.select()}
        />
        <Button type="button" variant="glass" size="sm" className="h-9 shrink-0 gap-1.5 rounded-full border-0" onClick={copy}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {confirming
            ? "Everyone using the current link loses it. Make a new one?"
            : "Shared somewhere it shouldn't be? Make a new link: the old one stops working."}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 rounded-full px-3 text-xs"
          onClick={replaceLink}
          onBlur={() => !pending && setConfirming(false)}
          disabled={pending}
        >
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : confirming ? "Make a new link" : "Replace link"}
        </Button>
      </div>
    </div>
  );
}

export function BoatCalendarSyncModal({
  open,
  onOpenChange,
  boatId,
  calendars,
  feed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boatId: string;
  calendars: ExternalCalendarRow[];
  feed: BoatFeedLink;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-lg overflow-x-hidden overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>Calendar sync</DialogTitle>
          <DialogDescription>
            Bring in busy times from other calendars, or share this boat&apos;s busy times with them.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-6 pt-1">
          <section className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium text-foreground">Import busy times</h3>
            <p className="text-xs text-muted-foreground">
              Paste a calendar&apos;s iCal link (Google Calendar: Settings, your calendar, Secret address in iCal
              format). Its events block the boat, and they&apos;re checked again every hour.
            </p>
            <BoatExternalCalendarSettings boatId={boatId} calendars={calendars} />
          </section>

          <section className="min-w-0 space-y-2 border-t border-glass-border pt-5">
            <h3 className="text-sm font-medium text-foreground">Share busy times</h3>
            <p className="text-xs text-muted-foreground">
              Add this link to another calendar or a marketplace (Google Calendar: Add calendar, From URL). It shows
              &quot;Busy&quot; only: no names, notes or prices.
            </p>
            <ExportSection boatId={boatId} feed={feed} />
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
