import Link from "next/link";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassFigure, GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import type { Cents } from "@/shared/money/types";
import { offerDayWords } from "../../domain/offer-rules";
import type { OfferGuest, OfferMoney, OfferPage, OfferTripRow } from "../../offer.types";
import { OFFERS_PATH, siteLine, siteWords } from "./offer-words";

/** The panels of one offer's page. Each gets only what the door gave this viewer. */

const dollars = (cents: Cents): string => formatCents(cents, { showZeroCents: false });

/** What it brought in, over its booked trips. For who may see KOS's money. */
export function OfferMoneyPanel({ money, booked }: { money: OfferMoney; booked: number }) {
  return (
    <GlassPanel title={`From ${plural(booked, "booked trip")}`} flush>
      <dl className="grid grid-cols-2 border-t border-glass-border">
        <GlassFigure
          label="Booked in total"
          value={dollars(money.bookedCents)}
          className="col-span-2 border-b border-glass-border"
        />
        <GlassFigure label="Guests saved" value={dollars(money.guestsSavedCents)} />
        <GlassFigure
          label="KOS keeps"
          value={dollars(money.kosKeepsCents)}
          className="border-l border-glass-border"
        />
      </dl>
    </GlassPanel>
  );
}

/** What the team sets around the deal, all of it still open to change, and what no longer is. */
export function OfferDetailsPanel({ offer, now }: { offer: OfferPage; now: Date }) {
  const { startsAt, endsAt, maxUses, createdByName } = offer;
  return (
    <GlassPanel
      title="Details"
      aside={
        offer.canEdit ? (
          <Button asChild variant="glass" size="pill-sm">
            <Link href={`${OFFERS_PATH}/${offer.id}/edit`}>Edit</Link>
          </Button>
        ) : null
      }
    >
      <KeyValueList>
        <KeyValueRow
          label={startsAt > now ? "Starts" : "Started"}
          value={offerDayWords(startsAt, now)}
        />
        <KeyValueRow
          label="Book by"
          value={endsAt === null ? "No last day" : offerDayWords(endsAt, now)}
        />
        <KeyValueRow label="Limit" value={maxUses === null ? "No limit" : plural(maxUses, "use")} />
        <KeyValueRow
          label="On the website"
          value={siteWords(offer, now)}
          sub={siteLine(offer, now) ?? undefined}
        />
        <KeyValueRow
          label="Made"
          value={`${offerDayWords(offer.createdAt, now)}${createdByName ? ` by ${createdByName}` : ""}`}
        />
      </KeyValueList>
      {offer.canEdit && offer.locked ? (
        <Notice tone="note">
          People already have {offer.code}, so the code, what it takes off and who it&apos;s for
          can&apos;t change. The rest can.
        </Notice>
      ) : null}
    </GlassPanel>
  );
}

/** Who a picked-guests code is for. Edit adds and takes off. */
export function OfferGuestsPanel({ guests }: { guests: OfferGuest[] }) {
  return (
    <GlassPanel title={plural(guests.length, "picked guest")} flush>
      <ul className="max-h-80 divide-y divide-glass-border overflow-y-auto border-t border-glass-border">
        {guests.map((g) => (
          <li key={g.customerId} className="px-5 py-3">
            <p className="truncate text-meta font-semibold">{g.name}</p>
            <p className="truncate text-meta text-muted-foreground">{g.email ?? "No email"}</p>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}

/** What the code took off; Lost and Cancelled trips stopped counting by themselves. */
function savedWords(trip: OfferTripRow): string {
  return trip.stage === "LOST" || trip.stage === "CANCELLED"
    ? "Use given back"
    : `${dollars(trip.savedCents)} off`;
}

/** Every trip with the code, newest first, whatever became of it. For who may see every trip. */
export function OfferTripsPanel({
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
      <GlassPanel title="Trips with this code">
        <EmptyLine>
          {works ? "None yet. Send the link out to get it going." : "No trip ever used it."}
        </EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel title="Trips with this code" flush>
      <ul className="divide-y divide-glass-border border-t border-glass-border">
        {trips.map((trip) => (
          <li key={trip.tripId}>
            <Link
              href={`/admin/trips/${trip.tripId}`}
              className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="min-w-0">
                <span className="block truncate text-body font-semibold">{trip.guestName}</span>
                <span className="mt-1 flex items-center gap-2 text-meta text-muted-foreground">
                  <StageBadge stage={trip.stage} />
                  <span className="truncate">
                    {formatTripRef(trip.number)}
                    <span className="max-sm:hidden">, {offerDayWords(trip.createdAt, now)}</span>
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {trip.totalCents > 0 ? (
                  <>
                    <span className="block text-body font-semibold">
                      {dollars(trip.totalCents)}
                    </span>
                    <span className="mt-1 block text-meta/6 text-muted-foreground">
                      {savedWords(trip)}
                    </span>
                  </>
                ) : (
                  <span className="text-meta text-muted-foreground">Not priced yet</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
