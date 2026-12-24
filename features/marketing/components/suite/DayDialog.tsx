"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { keyDatesBetween } from "@/features/marketing/domain/key-dates";
import { postStatus } from "@/features/marketing/domain/social-posts";
import type {
  CalendarCampaign,
  CalendarOffer,
  MarketingCalendar,
  SocialPost,
} from "@/features/marketing/marketing.types";
import {
  offerGroup,
  OFFERS_PATH,
  STATUS_CHIP,
} from "@/features/offers/components/admin/offer-words";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import type { LocalDate } from "@/shared/domain/local-time";
import { plural } from "@/shared/lib/utils/plural";
import { CampaignStatusBadge } from "../campaign-status";
import { PostStatusBadge } from "../posts/post-status";
import { useMarkPost } from "../posts/use-mark-post";
import { fullDayWords, offersOn } from "./calendar-grid";
import { itemsOn } from "./calendar-items";
import { focusDay } from "./MonthGrid";
import {
  campaignFact,
  CAMPAIGNS_PATH,
  ideaStudioPath,
  newCampaignPath,
  offerFact,
  postFact,
} from "./suite-words";

interface Day {
  calendar: MarketingCalendar;
  day: LocalDate;
  today: LocalDate;
  now: Date;
  onReschedule: (draft: CalendarCampaign) => void;
  onEditPost: (post: SocialPost) => void;
  onNewPost: () => void;
}

/** One day of the calendar, opened: everything on it, and what can be added to it. */
export function DayDialog({ onClose, ...of }: Day & { onClose: () => void }) {
  const { calendar, day, today } = of;
  const items = itemsOn(calendar, day);
  const posts = items.filter((item) => item.kind === "post").length;
  const counts = [
    [items.length - posts, "campaign"],
    [posts, "post"],
    [offersOn(calendar, day).length, "offer"],
  ] as const;
  const said = counts.filter(([n]) => n > 0).map(([n, what]) => plural(n, what));
  const keyDates = keyDatesBetween(day, day).map((d) => d.name);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusDay(day);
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>{fullDayWords(day, today)}</DialogTitle>
          <DialogDescription>
            {[...keyDates, said.join(", ") || "Nothing scheduled."].join(" · ")}
          </DialogDescription>
        </DialogHeader>
        <DayAgenda {...of} />
      </DialogContent>
    </Dialog>
  );
}

/** What the dialog holds. */
export function DayAgenda({ calendar, day, today, now, onReschedule, onEditPost, onNewPost }: Day) {
  const items = itemsOn(calendar, day);
  const offers = offersOn(calendar, day);
  return (
    <>
      {items.length + offers.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {items.map((item) =>
            item.kind === "post" ? (
              <PostRow key={item.of.id} post={item.of} today={today} onEdit={onEditPost} />
            ) : (
              <CampaignRow key={item.of.id} campaign={item.of} onReschedule={onReschedule} />
            )
          )}
          {offers.map((o) => (
            <OfferRow key={o.id} offer={o} now={now} />
          ))}
        </ul>
      ) : null}
      {/* Three pills, and room for them to wrap. */}
      <DialogFooter className="sm:flex-wrap">
        {day >= today ? (
          <Button asChild variant="glass" size="pill">
            <Link href={ideaStudioPath({ date: day })}>Generate ideas</Link>
          </Button>
        ) : null}
        <Button type="button" variant="glass" size="pill" onClick={onNewPost}>
          New post
        </Button>
        {/* A campaign can't go out on a day that has passed; a post that did can still be added. */}
        {day >= today ? (
          <Button asChild size="pill">
            <Link href={newCampaignPath({ day })}>New campaign</Link>
          </Button>
        ) : null}
      </DialogFooter>
    </>
  );
}

function Row({
  name,
  facts,
  tag,
  actions,
}: {
  name: ReactNode;
  facts: string[];
  /** On the right: its status, or its one button. */
  tag: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 py-4 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="line-clamp-2 text-sm leading-6 font-semibold wrap-anywhere">{name}</div>
          {facts.map((fact) => (
            <p key={fact} className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
              {fact}
            </p>
          ))}
        </div>
        {tag}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </li>
  );
}

function CampaignRow({
  campaign: c,
  onReschedule,
}: {
  campaign: CalendarCampaign;
  onReschedule: (draft: CalendarCampaign) => void;
}) {
  return (
    <Row
      name={c.label}
      facts={[campaignFact(c)]}
      tag={<CampaignStatusBadge status={c.status} failed={c.notSent} />}
      actions={
        <>
          <Button asChild variant="glass" size="pill-sm">
            <Link href={`${CAMPAIGNS_PATH}/${c.id}`} aria-label={`View campaign: ${c.label}`}>
              View campaign
            </Link>
          </Button>
          {c.status === "DRAFT" ? (
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
              aria-label={`Reschedule: ${c.label}`}
              onClick={() => onReschedule(c)}
            >
              Reschedule
            </Button>
          ) : null}
        </>
      }
    />
  );
}

function PostRow({
  post,
  today,
  onEdit,
}: {
  post: SocialPost;
  today: LocalDate;
  onEdit: (post: SocialPost) => void;
}) {
  const { marking, mark } = useMarkPost();
  return (
    <Row
      name={post.title}
      facts={[postFact(post), ...(post.campaign ? [`Campaign: ${post.campaign.label}`] : [])]}
      tag={<PostStatusBadge status={postStatus(post, today)} />}
      actions={
        <>
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            aria-label={`Edit: ${post.title}`}
            onClick={() => onEdit(post)}
          >
            Edit
          </Button>
          {/* Buffer publishes the ones it has: their status says so. */}
          {post.publishedAt === null && !post.buffer?.hold ? (
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
              disabled={marking}
              aria-label={`Mark as published: ${post.title}`}
              onClick={() => void mark(post.id, true)}
            >
              Mark as published
            </Button>
          ) : null}
        </>
      }
    />
  );
}

function OfferRow({ offer: o, now }: { offer: CalendarOffer; now: Date }) {
  const over = offerGroup(o.status) === "over";
  return (
    <Row
      name={
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone="offer">{o.code}</Badge>
          {o.discount}
        </span>
      }
      facts={[[offerFact(o, now), ...(over ? [STATUS_CHIP[o.status].label] : [])].join(" · ")]}
      tag={
        <Button asChild variant="glass" size="pill-sm">
          <Link href={`${OFFERS_PATH}/${o.id}`} aria-label={`View offer: ${o.code}`}>
            View offer
          </Link>
        </Button>
      }
    />
  );
}
