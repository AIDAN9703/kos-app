"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useNow } from "@/features/admin/hooks/useNow";
import { planCampaign } from "@/features/marketing/marketing.actions";
import type {
  CampaignChoice,
  MarketingCalendar,
  SocialPost,
} from "@/features/marketing/marketing.types";
import { moveSocialPost } from "@/features/marketing/social-posts.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { shiftMonth, teamToday, type LocalDate } from "@/shared/domain/local-time";
import { localDayWords, monthWords } from "@/shared/domain/when-words";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { PostSheet } from "../posts/PostSheet";
import { offersInMonth } from "./calendar-grid";
import { moved, type CalendarItem } from "./calendar-items";
import { CalendarKey } from "./calendar-key";
import { DayDialog } from "./DayDialog";
import { focusDay, MonthGrid } from "./MonthGrid";
import { MonthList } from "./MonthList";
import { OfferChips } from "./OfferChips";
import { PlanDayDialog, type PlannedDraft } from "./PlanDayDialog";
import { CALENDAR_PATH } from "./suite-words";

/** The sheet over the calendar: a post, or a new one for a day. */
interface OpenPost {
  post: SocialPost | null;
  day: LocalDate;
  /** It was opened from the day's dialog, so the keyboard goes back to the day. */
  fromDay: boolean;
}

/**
 * Marketing's calendar: one month in one panel, laid out as the admin's own Calendar. A press on
 * a campaign opens it, on a post its sheet, and on a day a dialog with what's on it and what can
 * be added. On a phone the grid is small, and the month's list under it is the thing to read.
 */
export function CampaignCalendar({
  calendar: saved,
  campaigns,
  readAt,
}: {
  calendar: MarketingCalendar;
  /** The ones a post can be part of. */
  campaigns: CampaignChoice[];
  /** When the page was read. */
  readAt: Date;
}) {
  // The clock's, not the page's: a calendar left open past midnight would start one for yesterday.
  const now = useNow(readAt);
  const today = teamToday(now);
  const router = useRouter();
  const { toast } = useToast();
  // A dragged item is on its new day at once, and back on its old one if the move is refused.
  const [calendar, showMoved] = useOptimistic(saved, moved);
  const [, startMove] = useTransition();
  const { month } = saved;
  const [open, setOpen] = useState<LocalDate | null>(null);
  const [planning, setPlanning] = useState<PlannedDraft | null>(null);
  const [post, setPost] = useState<OpenPost | null>(null);
  // The browser's Back changes the month under an open day, whose campaigns would be another month's.
  const [shown, setShown] = useState(month);
  if (shown !== month) {
    setShown(month);
    setOpen(null);
  }
  // Read again, an open post may be on another month's page: its sheet keeps the last it knew.
  const live = saved.posts.find((p) => p.id === post?.post?.id);
  if (post && live && live !== post.post) setPost({ ...post, post: live });

  function move(item: CalendarItem, day: LocalDate) {
    startMove(async () => {
      showMoved({ item, day });
      const { id } = item.of;
      const result = await (
        item.kind === "post"
          ? moveSocialPost({ postId: id, day })
          : planCampaign({ campaignId: id, day })
      ).catch(() => null);
      if (result?.success) {
        toast({ title: `Moved to ${localDayWords(day, now)}` });
        return;
      }
      toast({
        title: item.kind === "post" ? "Post not moved" : "Campaign not moved",
        description: result?.error ?? "Couldn't reach the server. Try again.",
        variant: "destructive",
      });
      // Someone else may have moved it, sent it or deleted it.
      router.refresh();
    });
  }

  const openPost = (post: SocialPost) => setPost({ post, day: post.day, fromDay: false });

  return (
    <GlassPanel flush>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5 pb-4">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="glass" size="pill">
            <Link href={CALENDAR_PATH} scroll={false}>
              Today
            </Link>
          </Button>
          <MonthLink month={shiftMonth(month, -1)} label="Previous month">
            <ChevronLeft />
          </MonthLink>
          <MonthLink month={shiftMonth(month, 1)} label="Next month">
            <ChevronRight />
          </MonthLink>
          <h2 className="ml-1 truncate text-[15px] font-semibold tracking-tight">
            {monthWords(month)}
          </h2>
        </div>
        <CalendarKey />
      </div>
      <OfferChips offers={offersInMonth(calendar)} now={now} />
      <MonthGrid
        calendar={calendar}
        now={now}
        today={today}
        onOpen={setOpen}
        onOpenPost={openPost}
        onMove={move}
      />
      <div className="md:hidden">
        <MonthList calendar={calendar} now={now} today={today} onOpenPost={openPost} />
      </div>
      {open !== null ? (
        <DayDialog
          calendar={calendar}
          day={open}
          today={today}
          now={now}
          onClose={() => setOpen(null)}
          onReschedule={({ id, label, day }) => {
            setOpen(null);
            setPlanning({ id, label, day });
          }}
          onEditPost={(post) => {
            setOpen(null);
            setPost({ post, day: open, fromDay: true });
          }}
          onNewPost={() => {
            setOpen(null);
            setPost({ post: null, day: open, fromDay: true });
          }}
        />
      ) : null}
      {planning ? (
        <PlanDayDialog draft={planning} now={now} onClose={() => setPlanning(null)} />
      ) : null}
      {post ? (
        <PostSheet
          post={post.post}
          start={{ day: post.day }}
          campaigns={campaigns}
          now={now}
          onClose={() => {
            setPost(null);
            if (post.fromDay) setTimeout(() => focusDay(post.day));
          }}
        />
      ) : null}
    </GlassPanel>
  );
}

function MonthLink({
  month,
  label,
  children,
}: {
  month: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <Button asChild variant="glass" size="icon-round">
      <Link href={`${CALENDAR_PATH}?month=${month}`} scroll={false} aria-label={label}>
        {children}
      </Link>
    </Button>
  );
}
