"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { channelsToSend, isOpen } from "@/features/marketing/domain/social-shares";
import { CHANNEL_LABEL, channelWords } from "@/features/marketing/domain/social-posts";
import type { SocialPost } from "@/features/marketing/marketing.types";
import { checkPost } from "@/features/marketing/social-shares.actions";
import { localDate, TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";
import type { SocialShare } from "@/features/marketing/social-shares.types";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import type { SocialShareStatus } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { teamTime } from "../screen-words";
import { BufferDialog } from "./BufferDialog";

const SHARE_STATUS: Record<SocialShareStatus, { label: string; tone: BadgeTone }> = {
  SENDING: { label: "Sending", tone: "info" },
  SCHEDULED: { label: "Scheduled", tone: "info" },
  NEEDS_APPROVAL: { label: "Needs approval", tone: "warning" },
  PUBLISHED: { label: "Published", tone: "success" },
  FAILED: { label: "Not published", tone: "destructive" },
  UNKNOWN: { label: "Check Buffer", tone: "warning" },
};

/** The line under a channel's name: why it wasn't published, else when it is. */
function shareLine(share: SocialShare): string {
  if (share.status === "FAILED") return share.error ?? "";
  if (share.status === "UNKNOWN") return "Buffer didn't confirm this post.";
  return teamTime(share.dueAt);
}

/** What came of Schedule post, the worst first. */
export function doneWords(shares: SocialShare[]): {
  title: string;
  description?: string;
  variant?: "destructive";
} {
  // Every channel has had its answer by now, so for one still sending it wasn't recorded.
  const sent = shares.map((s) =>
    s.status === "SENDING" ? { ...s, status: "UNKNOWN" as const } : s
  );
  for (const [status, title] of [
    ["FAILED", "Not scheduled on"],
    ["UNKNOWN", "Not confirmed on"],
  ] as const) {
    const missed = sent.filter((s) => s.status === status);
    if (missed.length === 0) continue;
    return {
      title: `${title} ${channelWords(missed.map((s) => s.channel))}`,
      description: shareLine(missed[0]),
      variant: "destructive",
    };
  }
  return sent.some((s) => s.status === "NEEDS_APPROVAL")
    ? { title: "Post sent for approval", description: "Approve it in Buffer." }
    : { title: "Post scheduled" };
}

/** What to say of a channel's post that was moved to another day in Buffer, or null. */
export function movedWords(was: SocialShare[], now: SocialShare[], today: Date): string | null {
  const dayOf = (share: SocialShare) => localDate(share.dueAt, TEAM_TIMEZONE);
  const moved = now.find(
    (s) => s.status !== "FAILED" && was.some((w) => w.id === s.id && dayOf(w) !== dayOf(s))
  );
  return moved
    ? `${CHANNEL_LABEL[moved.channel]} moved to ${localDayWords(dayOf(moved), today)}`
    : null;
}

/**
 * A saved post in Buffer: each channel's status, Schedule in Buffer for the ones still to send, and
 * Check status for the ones Buffer has or may have. Only for when Buffer is connected.
 */
export function BufferShare({
  post,
  shares,
  edited,
  onMoved,
}: {
  post: SocialPost;
  shares: SocialShare[];
  /** The sheet has changes to save first: a post is scheduled as it's saved. */
  edited: boolean;
  /** Its day was changed in Buffer: it may be on another month's page by now. */
  onMoved: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  // What the last press brought back, until the page has read them again a moment later.
  const [latest, setLatest] = useState<{ since: SocialShare[]; shares: SocialShare[] } | null>(
    null
  );
  const [reviewing, setReviewing] = useState(false);
  const [checking, setChecking] = useState(false);

  const own = latest?.since === shares ? latest.shares : shares;
  const toSend = post.publishedAt === null ? channelsToSend(post.channels, own) : [];
  const canSend = toSend.length > 0 && !edited;
  const retrying = toSend.every((c) => own.some((s) => s.channel === c));
  const waiting = own.some((s) => isOpen(s.status) && s.status !== "SENDING");

  async function check() {
    setChecking(true);
    const result = await checkPost(post.id).catch(() => null);
    setChecking(false);
    router.refresh();
    if (!result?.success || !result.data) {
      toast({
        title: "Status not checked",
        description: result?.error ?? "Couldn't reach the server. Try again.",
        variant: "destructive",
      });
      return;
    }
    const moved = movedWords(own, result.data, new Date());
    if (moved !== null) {
      toast({ title: moved, description: "Its day was changed in Buffer." });
      return onMoved();
    }
    setLatest({ since: shares, shares: result.data });
    toast({ title: "Status checked" });
  }

  function done(now: SocialShare[]) {
    setLatest({ since: shares, shares: now });
    setReviewing(false);
    router.refresh();
    toast(doneWords(now.filter((s) => toSend.includes(s.channel))));
  }

  return (
    <div role="group" aria-label="Buffer" className="flex flex-col gap-3 empty:hidden">
      {own.length > 0 ? (
        <ul className="divide-y divide-border border-y border-border">
          {own.map((share) => (
            <li key={share.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{CHANNEL_LABEL[share.channel]}</span>
                <span className="mt-0.5 block text-[13px] text-muted-foreground wrap-anywhere">
                  {shareLine(share)}
                </span>
              </span>
              <Badge tone={SHARE_STATUS[share.status].tone}>
                {SHARE_STATUS[share.status].label}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      {edited && toSend.length > 0 ? (
        <p className="text-[13px] text-muted-foreground">
          Save your changes to schedule this post in Buffer.
        </p>
      ) : null}
      {canSend || waiting ? (
        <div className="flex flex-wrap gap-2">
          {canSend ? (
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
              disabled={checking}
              onClick={() => setReviewing(true)}
            >
              {retrying ? "Retry" : "Schedule in Buffer"}
            </Button>
          ) : null}
          {waiting ? (
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
              disabled={checking}
              onClick={() => void check()}
            >
              {checking ? "Checking…" : "Check status"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {reviewing ? (
        <BufferDialog
          post={post}
          toSend={toSend}
          onDone={done}
          onClose={() => setReviewing(false)}
        />
      ) : null}
    </div>
  );
}
