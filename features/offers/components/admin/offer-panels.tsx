import type { ReactNode } from "react";
import Link from "next/link";
import { CampaignStatusBadge } from "@/features/marketing/components/campaign-status";
import { CAMPAIGNS_PATH, whenWords } from "@/features/marketing/components/suite/suite-words";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassColumns, GlassFigure, GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueRow } from "@/shared/components/blocks/key-value";
import { Notice } from "@/shared/components/blocks/notice";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import type { Cents } from "@/shared/money/types";
import { dealWords, offerDayWords } from "../../domain/offer-rules";
import type { OfferGuest, OfferPage, OfferTripRow } from "../../offer.types";
import { OfferFacts } from "./offer-facts";
import {
  datesWords,
  eligibilityWords,
  limitWords,
  siteLine,
  siteWords,
  timeLeftWords,
  usedWords,
} from "./offer-words";

/** The panels of one offer's page. Each gets only what the door gave this viewer. */

const dollars = (cents: Cents): string => formatCents(cents, { showZeroCents: false });

/** How it's going, across the top of the page. The money only for who may see KOS's. */
export function OfferFigures({ offer, now }: { offer: OfferPage; now: Date }) {
  const { money, booked, used, maxUses, endsAt } = offer;
  // Money lines wait for a booking: "KOS keeps $0" says nothing.
  const figures: { label: string; value: string; line: string | null }[] = [
    {
      label: "Redemptions",
      value: usedWords(offer),
      line:
        maxUses === null
          ? "Unlimited"
          : `${Math.max(0, maxUses - used).toLocaleString("en-US")} remaining`,
    },
    {
      label: "Bookings",
      value: booked.toLocaleString("en-US"),
      line: money && booked > 0 ? `${dollars(money.guestsSavedCents)} in discounts` : null,
    },
    ...(money
      ? [
          {
            label: "Revenue",
            value: dollars(money.bookedCents),
            line: booked > 0 ? `KOS keeps ${dollars(money.kosKeepsCents)}` : null,
          },
        ]
      : []),
    {
      label: "End date",
      value: endsAt === null ? "None" : offerDayWords(endsAt, now),
      line: timeLeftWords(offer, now),
    },
  ];
  return (
    <GlassPanel flush>
      <dl className={cn("grid grid-cols-2", money ? "md:grid-cols-4" : "md:grid-cols-3")}>
        {figures.map(({ label, value, line }) => (
          <GlassFigure
            key={label}
            label={label}
            value={<span className="text-2xl tracking-tight">{value}</span>}
            line={line}
            className="border-glass-border even:border-l max-md:nth-[n+3]:border-t md:not-first:border-l"
          />
        ))}
      </dl>
    </GlassPanel>
  );
}

/**
 * What it gives, to whom, when and where, and which of it can no longer change. `wide`: it has the
 * page's full width, so its rows go in two columns instead of a screen apart.
 */
export function OfferTermsPanel({
  offer,
  now,
  wide = false,
}: {
  offer: OfferPage;
  now: Date;
  wide?: boolean;
}) {
  const line = siteLine(offer, now);
  const created = offerDayWords(offer.createdAt, now);
  return (
    <GlassPanel title="Terms">
      <OfferFacts className={wide ? "md:grid md:grid-cols-2 md:gap-x-12" : undefined}>
        <KeyValueRow label="Discount" value={`${dealWords(offer)} the charter price`} />
        {offer.minCharterCents !== null ? (
          <KeyValueRow label="Minimum charter price" value={dollars(offer.minCharterCents)} />
        ) : null}
        <KeyValueRow label="Eligibility" value={eligibilityWords(offer)} />
        <KeyValueRow label="Active dates" value={datesWords(offer, now)} />
        <KeyValueRow label="Usage limit" value={limitWords(offer.maxUses)} />
        <KeyValueRow
          label="Website"
          value={
            <>
              {siteWords(offer, now)}
              {line ? (
                <span className="mt-0.5 block text-xs font-normal text-pretty text-muted-foreground">
                  {line}
                </span>
              ) : null}
            </>
          }
        />
        <KeyValueRow
          label="Created"
          value={offer.createdByName ? `${created} by ${offer.createdByName}` : created}
        />
      </OfferFacts>
      {offer.canEdit && offer.locked ? (
        <Notice tone="note">
          The promo code, discount and eligibility are locked because this offer has been redeemed
          or emailed.
        </Notice>
      ) : null}
    </GlassPanel>
  );
}

/**
 * Under the figures: its redemptions, the campaigns with it and its customers, with the terms beside
 * them (first on a phone). With none of those to show, the terms have the page's width.
 */
export function OfferBody({
  offer,
  campaigns,
  works,
  now,
}: {
  offer: OfferPage;
  /** None for who doesn't send any. */
  campaigns: CampaignListItem[];
  works: boolean;
  now: Date;
}) {
  const { trips, picked } = offer;
  if (!trips && campaigns.length === 0 && !picked?.length) {
    return <OfferTermsPanel offer={offer} now={now} wide />;
  }
  return (
    <GlassColumns sideFirst sideLabel="Terms" side={<OfferTermsPanel offer={offer} now={now} />}>
      {trips ? <OfferRedemptionsPanel trips={trips} works={works} now={now} /> : null}
      {campaigns.length > 0 ? <OfferCampaignsPanel campaigns={campaigns} now={now} /> : null}
      {picked?.length ? <OfferCustomersPanel guests={picked} /> : null}
    </GlassColumns>
  );
}

/** A panel's hairline rows. */
function Rows({ children, scroll = false }: { children: ReactNode; scroll?: boolean }) {
  return (
    <ul
      className={cn(
        "divide-y divide-glass-border border-t border-glass-border",
        scroll && "max-h-80 overflow-y-auto"
      )}
    >
      {children}
    </ul>
  );
}

/** A panel's count, beside its title. */
function Count({ n }: { n: number }) {
  return (
    <span className="text-sm text-muted-foreground tabular-nums">{n.toLocaleString("en-US")}</span>
  );
}

/** The campaigns with its code, for who sends them. */
function OfferCampaignsPanel({ campaigns, now }: { campaigns: CampaignListItem[]; now: Date }) {
  return (
    <GlassPanel title="Campaigns" aside={<Count n={campaigns.length} />} flush>
      <Rows>
        {campaigns.map((c) => (
          <li key={c.id}>
            <Link
              href={`${CAMPAIGNS_PATH}/${c.id}`}
              className="flex items-center justify-between gap-4 px-5 py-3 transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{campaignLabel(c)}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {whenWords(c, now)}
                </span>
              </span>
              <CampaignStatusBadge status={c.status} failed={c.failedSend !== null} />
            </Link>
          </li>
        ))}
      </Rows>
    </GlassPanel>
  );
}

/** Who an offer for specific customers is for. Edit adds and removes them. */
function OfferCustomersPanel({ guests }: { guests: OfferGuest[] }) {
  return (
    <GlassPanel title="Specific customers" aside={<Count n={guests.length} />} flush>
      <Rows scroll>
        {guests.map((g) => (
          <li key={g.customerId} className="px-5 py-3">
            <p className="truncate text-sm font-semibold">{g.name}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{g.email ?? "No email"}</p>
          </li>
        ))}
      </Rows>
    </GlassPanel>
  );
}

const HEAD = "px-3 py-2.5 text-left text-xs font-medium text-muted-foreground first:pl-5 last:pr-5";
const CELL = "px-3 py-3 align-middle text-sm first:pl-5 last:pr-5";

/** What the code took off. A Lost or Cancelled trip stopped counting by itself. */
function Discount({ trip }: { trip: OfferTripRow }) {
  const gone = trip.stage === "LOST" || trip.stage === "CANCELLED";
  if (gone || trip.totalCents <= 0) {
    return <span className="text-muted-foreground">{gone ? "Not counted" : "Not priced"}</span>;
  }
  return (
    <>
      {dollars(trip.savedCents)}
      {/* A phone has no column heads to say what it is. */}
      <span className="sm:hidden"> off</span>
    </>
  );
}

/** Every trip with the code, newest first, whatever became of it. For who may see every trip. */
export function OfferRedemptionsPanel({
  trips,
  works,
  now,
}: {
  trips: OfferTripRow[];
  works: boolean;
  now: Date;
}) {
  if (trips.length === 0) {
    return (
      <GlassPanel title="Redemptions">
        <EmptyLine>
          {works ? "No redemptions yet. Share the link with customers." : "No redemptions."}
        </EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel title="Redemptions" flush>
      <table className="w-full border-t border-glass-border">
        <thead className="bg-glass-inset max-sm:sr-only">
          <tr>
            <th className={HEAD}>Customer</th>
            <th className={cn(HEAD, "max-sm:hidden")}>Status</th>
            <th className={cn(HEAD, "max-sm:hidden")}>Date</th>
            <th className={cn(HEAD, "text-right")}>Discount</th>
            <th className={cn(HEAD, "text-right")}>Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-glass-border sm:border-t sm:border-glass-border">
          {trips.map((trip) => (
            // The name's link covers the row.
            <tr
              key={trip.tripId}
              className="relative transition-colors hover:bg-glass-inset has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-inset"
            >
              <td className={CELL}>
                <Link
                  href={`/admin/trips/${trip.tripId}`}
                  className="line-clamp-2 font-semibold wrap-anywhere outline-none after:absolute after:inset-0"
                >
                  {trip.guestName}
                </Link>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {formatTripRef(trip.number)}
                </span>
                <span className="mt-1.5 block sm:hidden">
                  <StageBadge stage={trip.stage} />
                </span>
              </td>
              <td className={cn(CELL, "max-sm:hidden")}>
                <StageBadge stage={trip.stage} />
              </td>
              <td className={cn(CELL, "whitespace-nowrap max-sm:hidden")}>
                {offerDayWords(trip.createdAt, now)}
              </td>
              <td className={cn(CELL, "text-right whitespace-nowrap tabular-nums")}>
                <Discount trip={trip} />
              </td>
              <td className={cn(CELL, "text-right font-semibold whitespace-nowrap tabular-nums")}>
                {trip.totalCents > 0 ? dollars(trip.totalCents) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </GlassPanel>
  );
}
