"use client";

import { useState } from "react";
import { postStatus } from "@/features/marketing/domain/social-posts";
import type { CampaignChoice, SocialPost } from "@/features/marketing/marketing.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  atLocalMinutes,
  TEAM_TIMEZONE,
  teamToday,
  type LocalDate,
} from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";
import { ChannelIcons } from "./posts/ChannelIcons";
import { PostSheet } from "./posts/PostSheet";
import { PostStatusBadge } from "./posts/post-status";
import { teamTime } from "./screen-words";

/** "Sat, Dec 26, 10:00 AM ET", or "Sat, Dec 26" with no time set. */
function postWhen({ day, minutes }: SocialPost, now: Date): string {
  return minutes === null
    ? localDayWords(day, now)
    : teamTime(atLocalMinutes(day, minutes, TEAM_TIMEZONE), now);
}

/**
 * The social posts that are part of a campaign, by day, on the draft's page and on the scheduled or
 * sent one's. Pressing one opens it, and New post starts one for this campaign.
 */
export function CampaignPosts({
  posts,
  campaign,
  day,
  now,
}: {
  posts: SocialPost[];
  campaign: CampaignChoice;
  /** The day the campaign goes: a new post starts on it, unless it has passed. */
  day: LocalDate | null;
  now: Date;
}) {
  const [open, setOpen] = useState<SocialPost | "new" | null>(null);
  const today = teamToday(now);
  return (
    <GlassPanel
      title="Social posts"
      flush
      aside={
        <Button type="button" variant="glass" size="pill-sm" onClick={() => setOpen("new")}>
          New post
        </Button>
      }
    >
      {posts.length === 0 ? (
        <EmptyLine className="px-5 pb-5">No posts planned.</EmptyLine>
      ) : (
        <ul className="divide-y divide-glass-border border-t border-glass-border">
          {posts.map((post) => (
            <li key={post.id}>
              <button
                type="button"
                onClick={() => setOpen(post)}
                className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{post.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs text-muted-foreground">
                    {postWhen(post, now)}
                    <ChannelIcons channels={post.channels} />
                  </span>
                </span>
                <PostStatusBadge status={postStatus(post, today)} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open !== null ? (
        <PostSheet
          post={open === "new" ? null : (posts.find((p) => p.id === open.id) ?? open)}
          start={{ day: day !== null && day >= today ? day : undefined, campaignId: campaign.id }}
          campaigns={[campaign]}
          now={now}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </GlassPanel>
  );
}
