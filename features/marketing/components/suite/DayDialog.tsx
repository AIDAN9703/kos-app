"use client";

import Link from "next/link";
import type { CalendarCampaign, MarketingCalendar } from "@/features/marketing/marketing.types";
import { OFFERS_PATH, STATUS_CHIP } from "@/features/offers/components/admin/offer-words";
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
import { fullDayWords, onDay } from "./calendar-grid";
import { focusDay } from "./MonthGrid";
import { campaignFact, CAMPAIGNS_PATH, newCampaignPath, offerFact } from "./suite-words";

const FACT = "mt-1 text-[13px] font-normal text-muted-foreground tabular-nums";

interface Day {
  calendar: MarketingCalendar;
  day: LocalDate;
  today: LocalDate;
  now: Date;
  onReschedule: (draft: CalendarCampaign) => void;
}

/** One day of the calendar, opened: everything on it, and a new campaign for it. */
export function DayDialog({ onClose, ...of }: Day & { onClose: () => void }) {
  const { calendar, day, today } = of;
  const { campaigns, offers } = onDay(calendar, day);
  const counts = [
    ...(campaigns.length > 0 ? [plural(campaigns.length, "campaign")] : []),
    ...(offers.length > 0 ? [plural(offers.length, "offer")] : []),
  ];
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
            {counts.length > 0 ? counts.join(", ") : "Nothing scheduled."}
          </DialogDescription>
        </DialogHeader>
        <DayAgenda {...of} />
      </DialogContent>
    </Dialog>
  );
}

/** What the dialog holds. */
export function DayAgenda({ calendar, day, today, now, onReschedule }: Day) {
  const { campaigns, offers } = onDay(calendar, day);
  return (
    <>
      {campaigns.length + offers.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {campaigns.map((c) => (
            <li key={c.id} className="flex flex-col gap-3 py-4 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-sm font-semibold">
                  <p className="line-clamp-2 wrap-anywhere">{c.label}</p>
                  <p className={FACT}>{campaignFact(c)}</p>
                </div>
                <CampaignStatusBadge status={c.status} />
              </div>
              <div className="flex flex-wrap gap-2">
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
              </div>
            </li>
          ))}
          {offers.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 py-4 last:pb-0">
              <div className="min-w-0 text-sm font-semibold">
                <p className="flex flex-wrap items-center gap-2">
                  <Badge tone="offer">{o.code}</Badge>
                  {o.discount}
                </p>
                <p className={FACT}>
                  {offerFact(o, now)}
                  {o.status === "LIVE" || o.status === "COMING_UP"
                    ? ""
                    : ` · ${STATUS_CHIP[o.status].label}`}
                </p>
              </div>
              <Button asChild variant="glass" size="pill-sm">
                <Link href={`${OFFERS_PATH}/${o.id}`} aria-label={`View offer: ${o.code}`}>
                  View offer
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {day >= today ? (
        <DialogFooter>
          <Button asChild size="pill">
            <Link href={newCampaignPath({ day })}>New campaign</Link>
          </Button>
        </DialogFooter>
      ) : null}
    </>
  );
}
