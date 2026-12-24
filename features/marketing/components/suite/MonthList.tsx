import type { ReactNode } from "react";
import Link from "next/link";
import type { MarketingCalendar, SocialPost } from "@/features/marketing/marketing.types";
import { postStatus } from "@/features/marketing/domain/social-posts";
import {
  offerGroup,
  OFFERS_PATH,
  STATUS_CHIP,
} from "@/features/offers/components/admin/offer-words";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { Badge } from "@/shared/components/ui/badge";
import type { LocalDate } from "@/shared/domain/local-time";
import { monthName, shortDayWords } from "@/shared/domain/when-words";
import { cn } from "@/shared/lib/utils/general-utils";
import { CampaignStatusBadge } from "../campaign-status";
import { PostStatusBadge } from "../posts/post-status";
import { monthWeeks, offersInMonth } from "./calendar-grid";
import { itemLook, itemName, type CalendarItem } from "./calendar-items";
import { LOOK_FILL } from "./calendar-key";
import { campaignFact, CAMPAIGNS_PATH, offerFact, postFact } from "./suite-words";

/** The month on a phone, under its grid: the campaigns and posts by day, then the offers. */
export function MonthList({
  calendar,
  now,
  today,
  onOpenPost,
}: {
  calendar: MarketingCalendar;
  now: Date;
  today: LocalDate;
  onOpenPost: (post: SocialPost) => void;
}) {
  const days = monthWeeks(calendar)
    .flat()
    .filter((d) => d.inMonth && d.items.length > 0);
  const offers = offersInMonth(calendar);
  return (
    <div className="flex flex-col gap-4 p-5">
      {days.length === 0 ? (
        <EmptyLine>{`No campaigns or posts in ${monthName(calendar.month)}.`}</EmptyLine>
      ) : null}
      {days.map(({ day, items }) => (
        <Group
          key={day}
          title={day === today ? "Today" : shortDayWords(day)}
          className={cn(
            day === today ? "text-primary-strong" : day < today && "text-muted-foreground"
          )}
        >
          {items.map((item) => (
            <ItemRow key={item.of.id} item={item} today={today} onOpenPost={onOpenPost} />
          ))}
        </Group>
      ))}
      {offers.length > 0 ? (
        <Group title="Offers">
          {offers.map((o) => (
            <Row
              key={o.id}
              href={`${OFFERS_PATH}/${o.id}`}
              edge={offerGroup(o.status) === "over" ? "bg-muted-foreground" : "bg-primary"}
              name={`${o.code} · ${o.discount}`}
              fact={offerFact(o, now)}
              tag={<Badge tone={STATUS_CHIP[o.status].tone}>{STATUS_CHIP[o.status].label}</Badge>}
            />
          ))}
        </Group>
      ) : null}
    </div>
  );
}

function ItemRow({
  item,
  today,
  onOpenPost,
}: {
  item: CalendarItem;
  today: LocalDate;
  onOpenPost: (post: SocialPost) => void;
}) {
  const row = { edge: LOOK_FILL[itemLook(item, today)], name: itemName(item) };
  if (item.kind === "post") {
    return (
      <Row
        {...row}
        onPress={() => onOpenPost(item.of)}
        fact={postFact(item.of)}
        tag={<PostStatusBadge status={postStatus(item.of, today)} />}
      />
    );
  }
  return (
    <Row
      {...row}
      href={`${CAMPAIGNS_PATH}/${item.of.id}`}
      fact={campaignFact(item.of)}
      tag={<CampaignStatusBadge status={item.of.status} failed={item.of.notSent} />}
    />
  );
}

function Group({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className={cn("text-sm font-semibold", className)}>{title}</h3>
      <ul className="mt-1.5 flex flex-col gap-1.5">{children}</ul>
    </section>
  );
}

const ROW =
  "relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-xl bg-glass-inset py-2.5 pr-3 pl-4 text-left transition-colors outline-none hover:bg-glass-strong focus-visible:ring-2 focus-visible:ring-ring";

/** A link to its page (`href`), or a button for a post, which opens over the calendar. */
function Row({
  edge,
  name,
  fact,
  tag,
  ...to
}: {
  edge: string;
  name: string;
  fact: string;
  tag: ReactNode;
} & ({ href: string } | { onPress: () => void })) {
  const inside = (
    <>
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", edge)} />
      <span className="min-w-0">
        <span className="line-clamp-2 text-sm font-semibold wrap-anywhere">{name}</span>
        <span className="mt-0.5 block text-[13px] text-muted-foreground tabular-nums">{fact}</span>
      </span>
      {tag}
    </>
  );
  return (
    <li>
      {"href" in to ? (
        <Link href={to.href} className={ROW}>
          {inside}
        </Link>
      ) : (
        <button type="button" onClick={to.onPress} className={ROW}>
          {inside}
        </button>
      )}
    </li>
  );
}
