"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { format, formatDistanceStrict } from "date-fns";
import { Check, Copy, Loader2, RefreshCw, X } from "lucide-react";
import {
  addExternalCalendar,
  removeExternalCalendar,
  setExternalCalendarEnabled,
  syncExternalCalendarNow,
} from "@/features/availability/actions/external-calendar.actions";
import { useNow } from "@/features/admin/hooks/useNow";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import type { BoatFeedLink, ExternalCalendarRow } from "@/features/boats/boat-calendar.types";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { saveError } from "@/shared/components/EditRow";
import { Field } from "@/shared/components/ui/field";

/**
 * "synced 8 min ago", "hasn't synced since Tue", "paused", "waiting for the
 * first sync". The times depend on the browser's clock and zone, so the
 * server render (and the first browser render, to match it) leaves them out:
 * `now` is null until the page is hydrated (useNow).
 */
function syncWords(cal: ExternalCalendarRow, now: Date | null): { text: string; problem: boolean } {
  if (!cal.enabled) return { text: "paused", problem: false };
  if (cal.lastError) {
    if (!cal.lastSyncedAt) return { text: "hasn't synced yet", problem: true };
    return {
      text: now ? `hasn't synced since ${format(cal.lastSyncedAt, "EEE")}` : "hasn't synced lately",
      problem: true,
    };
  }
  if (cal.lastSyncedAt) {
    return {
      text: now ? `synced ${formatDistanceStrict(cal.lastSyncedAt, now)} ago` : "synced",
      problem: false,
    };
  }
  return { text: "waiting for the first sync", problem: false };
}

/** One line of the list: hairline rows, the way every panel lists things. */
function Row({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-2.5 border-t border-glass-border py-1.5">
      {children}
    </div>
  );
}

/** What the rows call: staff's actions by default, the owner portal's own on /owner (PORTALS 4.2). */
export interface CalendarImportDoors {
  add: (
    boatId: string,
    input: { name: string; icalUrl: string }
  ) => Promise<ActionResponse<unknown>>;
  sync: (calendarId: string) => Promise<ActionResponse<unknown>>;
  setEnabled: (calendarId: string, enabled: boolean) => Promise<ActionResponse<unknown>>;
  remove: (calendarId: string) => Promise<ActionResponse<unknown>>;
}

const STAFF_IMPORT_DOORS: CalendarImportDoors = {
  add: addExternalCalendar,
  sync: syncExternalCalendarNow,
  setEnabled: setExternalCalendarEnabled,
  remove: removeExternalCalendar,
};

/**
 * Connected calendars (PORTALS 9.8, under the boat's calendar): the iCal
 * feeds it imports busy times from, each with its sync state, Retry, a
 * switch and remove; Connect adds one. Then the boat's export feed (busy
 * times only), to copy or replace. `readOnly` (an admin's "Open as owner")
 * lists them with their sync state only: no Connect, Retry, switch or
 * remove, and the feed can be copied but not replaced.
 */
export function ConnectedCalendars({
  boatId,
  calendars,
  feed,
  doors = STAFF_IMPORT_DOORS,
  readOnly = false,
}: {
  boatId: string;
  calendars: ExternalCalendarRow[];
  /** The export feed; null leaves it out (the owner portal). */
  feed: BoatFeedLink | null;
  doors?: CalendarImportDoors;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const now = useNow(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [removing, setRemoving] = useState<ExternalCalendarRow | null>(null);

  async function run(id: string, action: () => Promise<ActionResponse<unknown>>, done: string) {
    setBusyId(id);
    try {
      const result = await action();
      if (result.success) {
        toast({ title: done, description: result.message });
        router.refresh();
      } else {
        toast({
          title: "Something went wrong",
          description: saveError(result),
          variant: "destructive",
        });
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col border-t border-glass-border pt-3">
      <div className="flex items-center justify-between gap-2 pb-2">
        <h3 className="text-sm font-semibold text-foreground">Connected calendars</h3>
        {readOnly ? null : (
          <Button type="button" variant="glass" size="pill-sm" onClick={() => setConnecting(true)}>
            Connect
          </Button>
        )}
      </div>
      {calendars.length === 0 ? (
        <EmptyLine className="pb-3">
          {readOnly
            ? "None connected."
            : "None yet. Connect another site's calendar and its bookings block this boat."}
        </EmptyLine>
      ) : null}
      {calendars.map((cal) => {
        const words = syncWords(cal, now);
        const busy = busyId === cal.id;
        return (
          <Row key={cal.id}>
            <span
              className="min-w-0 flex-1 truncate text-[13px]"
              title={cal.lastError ?? cal.icalUrl}
            >
              <span className="font-semibold text-foreground">{cal.name}</span>{" "}
              <span
                className={cn(
                  words.problem ? "font-medium text-destructive" : "text-muted-foreground"
                )}
              >
                {words.text}
              </span>
            </span>
            {busy ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
            ) : null}
            {readOnly ? null : words.problem ? (
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                className="shrink-0"
                disabled={busy}
                onClick={() => run(cal.id, () => doors.sync(cal.id), "Synced")}
              >
                <RefreshCw />
                Retry
              </Button>
            ) : null}
            {readOnly ? null : (
              <>
                <Switch
                  checked={cal.enabled}
                  disabled={busy}
                  aria-label={`Sync ${cal.name}`}
                  onCheckedChange={(on) =>
                    run(
                      cal.id,
                      () => doors.setEnabled(cal.id, on),
                      on ? "Sync resumed" : "Sync paused"
                    )
                  }
                />
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Remove ${cal.name}`}
                  onClick={() => setRemoving(cal)}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </>
            )}
          </Row>
        );
      })}
      {feed ? <ExportFeed boatId={boatId} feed={feed} readOnly={readOnly} /> : null}
      {readOnly ? null : (
        <ConnectDialog
          boatId={boatId}
          add={doors.add}
          open={connecting}
          onOpenChange={setConnecting}
        />
      )}
      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>Its imported busy times go with it.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="glass" size="pill" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="pill"
              onClick={() => {
                const cal = removing;
                setRemoving(null);
                if (cal) void run(cal.id, () => doors.remove(cal.id), "Calendar removed");
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The boat's export link: busy times only. A new link retires every one handed out before. */
function ExportFeed({
  boatId,
  feed,
  readOnly,
}: {
  boatId: string;
  feed: BoatFeedLink;
  readOnly: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  if (feed.error) return <p className="text-sm text-warning">{feed.error}</p>;
  if (!feed.url) return null;
  const url = feed.url;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the clipboard is blocked: the link is still there to select */
    }
  }

  function replace() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    start(async () => {
      const result = await saveBoatBookingSettingsAction({
        boatId,
        patch: { feedTokenVersion: feed.version + 1 },
      });
      setConfirming(false);
      if (result.success) {
        toast({
          title: "New link made",
          description: "The old link stops working. Share this one instead.",
        });
        router.refresh();
      } else {
        toast({
          title: "Couldn't make a new link",
          description: result.error,
          variant: "destructive",
        });
      }
    });
  }

  // The link on a line of its own under the name (cut short to fit), the buttons beside it,
  // or under it on a phone.
  return (
    <div className="flex flex-col gap-2 border-t border-glass-border py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-[13px] font-semibold text-foreground">Export feed</p>
          <p className="truncate font-mono text-xs text-muted-foreground" title={url}>
            {url.replace(/^https?:\/\//, "")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="glass" size="pill-sm" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy link"}
          </Button>
          {readOnly ? null : (
            <Button
              type="button"
              variant={confirming ? "destructive" : "glass"}
              size="pill-sm"
              onClick={replace}
              onBlur={() => !pending && setConfirming(false)}
              disabled={pending}
            >
              {pending ? (
                <Loader2 className="animate-spin" />
              ) : confirming ? (
                "Make a new link"
              ) : (
                "Replace link"
              )}
            </Button>
          )}
        </div>
      </div>
      {confirming ? (
        <p className="text-xs text-muted-foreground">
          Everyone using the current link loses it. Press again to make a new one.
        </p>
      ) : null}
    </div>
  );
}

/** Connect: an iCal link whose events block the boat, checked again every hour. */
function ConnectDialog({
  boatId,
  add,
  open,
  onOpenChange,
}: {
  boatId: string;
  add: CalendarImportDoors["add"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function connect() {
    if (!name.trim() || !url.trim()) {
      setError("Add a name and the iCal link.");
      return;
    }
    start(async () => {
      setError(null);
      const result = await add(boatId, { name, icalUrl: url });
      if (!result.success) {
        setError(saveError(result));
        return;
      }
      const failed = result.message?.startsWith("Calendar added, but");
      toast({
        title: failed ? "Calendar added" : "Calendar connected",
        description: failed ? result.message : undefined,
        variant: failed ? "destructive" : undefined,
      });
      setName("");
      setUrl("");
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect a calendar</DialogTitle>
          <DialogDescription>
            Its events block the boat, checked every hour. In Google Calendar: Settings, the
            calendar, Secret address in iCal format.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Field label="Name" htmlFor="calendar-name">
            <Input
              id="calendar-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Boatsetter"
            />
          </Field>
          <Field label="iCal link" htmlFor="calendar-url">
            <Input
              id="calendar-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
              className="font-mono"
            />
          </Field>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="glass"
            size="pill"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button size="pill" onClick={connect} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : "Connect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
