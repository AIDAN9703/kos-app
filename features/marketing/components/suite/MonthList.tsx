import type { ReactNode } from "react";
import Link from "next/link";
import type { MarketingCalendar } from "@/features/marketing/marketing.types";
import { OFFERS_PATH, STATUS_CHIP } from "@/features/offers/components/admin/offer-words";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { Badge } from "@/shared/components/ui/badge";
import { monthDays, monthOf, type LocalDate } from "@/shared/domain/local-time";
import { monthName, shortDayWords } from "@/shared/domain/when-words";
import { cn } from "@/shared/lib/utils/general-utils";
import { CampaignStatusBadge } from "../campaign-status";
import { STATUS_FILL } from "./calendar-key";
import { campaignFact, CAMPAIGNS_PATH, offerFact } from "./suite-words";

/** The month on a phone, under its grid: the campaigns by day, then the offers. */
export function MonthList({
  calendar,
  now,
  today,
}: {
  calendar: MarketingCalendar;
  now: Date;
  today: LocalDate;
}) {
  const { month } = calendar;
  const { first, next } = monthDays(month);
  const campaigns = calendar.campaigns.filter((c) => monthOf(c.day) === month);
  const offers = calendar.offers.filter((o) => o.from < next && (o.to === null || o.to >= first));
  const days = [...new Set(campaigns.map((c) => c.day))];
  return (
    <div className="flex flex-col gap-4 p-5">
      {days.length === 0 ? <EmptyLine>{`No campaigns in ${monthName(month)}.`}</EmptyLine> : null}
      {days.map((day) => (
        <Group
          key={day}
          title={day === today ? "Today" : shortDayWords(day)}
          className={cn(
            day === today ? "text-primary-strong" : day < today && "text-muted-foreground"
          )}
        >
          {campaigns
            .filter((c) => c.day === day)
            .map((c) => (
              <Row
                key={c.id}
                href={`${CAMPAIGNS_PATH}/${c.id}`}
                edge={STATUS_FILL[c.status]}
                name={c.label}
                fact={campaignFact(c)}
                tag={<CampaignStatusBadge status={c.status} />}
              />
            ))}
        </Group>
      ))}
      {offers.length > 0 ? (
        <Group title="Offers">
          {offers.map((o) => (
            <Row
              key={o.id}
              href={`${OFFERS_PATH}/${o.id}`}
              edge={
                o.status === "LIVE" || o.status === "COMING_UP"
                  ? "bg-primary/60"
                  : "bg-muted-foreground"
              }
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

function Row({
  href,
  edge,
  name,
  fact,
  tag,
}: {
  href: string;
  edge: string;
  name: string;
  fact: string;
  tag: ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        className="relative flex items-center justify-between gap-3 overflow-hidden rounded-xl bg-glass-inset py-2.5 pr-3 pl-4 transition-colors outline-none hover:bg-glass-strong focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", edge)} />
        <span className="min-w-0">
          <span className="line-clamp-2 text-sm font-semibold wrap-anywhere">{name}</span>
          <span className="mt-0.5 block text-[13px] text-muted-foreground tabular-nums">
            {fact}
          </span>
        </span>
        {tag}
      </Link>
    </li>
  );
}
