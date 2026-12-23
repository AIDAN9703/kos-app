"use client";

import { parseAsStringLiteral, useQueryState } from "nuqs";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { SegmentedPills } from "@/shared/admin/filters";
import type { OfferListItem } from "../../offer.types";
import { CopyOfferLink } from "./CopyOfferLink";
import { OfferTicket } from "./OfferTicket";
import { OFFER_GROUPS, offerGroup, OFFERS_PATH, type OfferGroup } from "./offer-words";

const LABELS: Record<OfferGroup, string> = { live: "Live", soon: "Coming up", over: "Over" };

const NOTHING: Record<OfferGroup, string> = {
  live: "No offer is live",
  soon: "Nothing is coming up",
  over: "No offer has ended yet",
};

/**
 * Every offer as a ticket, under Live, Coming up and Over (?show=). Without a pick it opens on the
 * first of them that has any, so a code that starts next week is never behind an empty page.
 */
export function OffersBoard({ offers, now }: { offers: OfferListItem[]; now: Date }) {
  const [picked, setPicked] = useQueryState("show", parseAsStringLiteral(OFFER_GROUPS));
  const of = (group: OfferGroup) => offers.filter((o) => offerGroup(o.status) === group);
  const show = picked ?? OFFER_GROUPS.find((group) => of(group).length > 0) ?? "live";
  const shown = of(show);
  return (
    <div className="flex flex-col gap-5">
      <SegmentedPills
        label="Which offers"
        fill
        options={OFFER_GROUPS.map((group) => ({
          value: group,
          label: LABELS[group],
          count: of(group).length,
        }))}
        value={show}
        onChange={(group) => void setPicked(group)}
      />
      {shown.length === 0 ? (
        <EmptyState title={NOTHING[show]} />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20.5rem),1fr))] gap-4 sm:gap-5">
          {shown.map((offer) => (
            <li key={offer.id}>
              <OfferTicket
                offer={offer}
                now={now}
                href={`${OFFERS_PATH}/${offer.id}`}
                // A code that's over has no link worth sending.
                action={show === "over" ? null : <CopyOfferLink code={offer.code} size="pill-sm" />}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
