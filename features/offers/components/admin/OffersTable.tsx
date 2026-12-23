"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { SegmentedPills } from "@/shared/admin/filters";
import { Badge } from "@/shared/components/ui/badge";
import type { OfferListItem } from "../../offer.types";
import { CopyOfferLink } from "./CopyOfferLink";
import { Redemptions } from "./redemptions";
import {
  datesWords,
  dealFigure,
  eligibilityWords,
  hurryWords,
  minimumWords,
  OFFER_GROUPS,
  offerGroup,
  OFFERS_PATH,
  STATUS_CHIP,
  usedWords,
  type OfferGroup,
} from "./offer-words";

const LABELS: Record<OfferGroup, string> = { live: "Active", soon: "Scheduled", over: "Ended" };

const col = createColumnHelper<OfferListItem>();

/**
 * A column from the screen width that has room for it. A phone has only the offer, with the
 * discount, the dates and the count in it, and the status. Every column but the offer has a set
 * width, so none of them moves when a pill changes the rows.
 */
function meta(from: string, width: string, align = "") {
  return {
    headerClassName: `hidden ${from} ${width} ${align}`,
    cellClassName: `hidden ${from} ${align}`,
  };
}
const FROM_MD = "md:table-cell";
const FROM_XL = "xl:table-cell";
const FROM_WIDE = "min-[1400px]:table-cell";

/** Its active dates, over what's about to stop it, in amber. */
function Dates({ offer, now }: { offer: OfferListItem; now: Date }) {
  const hurry = hurryWords(offer, now);
  return (
    <span className="block text-sm">
      {/* Two dates with their years go on two lines, split at the dash and nowhere else. */}
      {datesWords(offer, now).replaceAll(" ", "\u00a0")}
      {hurry ? (
        <span className="mt-0.5 block text-xs font-semibold text-warning">{hurry}</span>
      ) : null}
    </span>
  );
}

/** The name, over the code guests type: the code alone when it has no other name. */
function OfferCell({ offer, now }: { offer: OfferListItem; now: Date }) {
  const code = <Badge tone="offer">{offer.code}</Badge>;
  const named = offer.name !== offer.code;
  const figure = `${dealFigure(offer)} off`;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <Link
        href={`${OFFERS_PATH}/${offer.id}`}
        // The row's own press would open it a second time.
        onClick={(e) => e.stopPropagation()}
        className="line-clamp-2 max-w-full rounded-sm text-sm font-semibold wrap-anywhere whitespace-normal outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {named ? offer.name : code}
      </Link>
      <span className="flex flex-wrap items-center gap-2 empty:hidden">
        {named ? code : null}
        <span className="text-sm font-semibold md:hidden">{figure}</span>
      </span>
      <span className="flex flex-col gap-1.5 text-muted-foreground md:hidden">
        <Dates offer={offer} now={now} />
        <span className="text-xs">{usedWords(offer)} redeemed</span>
      </span>
    </div>
  );
}

function columnsFor(now: Date) {
  return [
    col.display({
      id: "offer",
      header: "Offer",
      cell: ({ row }) => <OfferCell offer={row.original} now={now} />,
    }),
    col.display({
      id: "discount",
      header: "Discount",
      meta: meta(FROM_MD, "w-32"),
      cell: ({ row: { original: o } }) => (
        <span className="block text-sm font-semibold tabular-nums">
          {dealFigure(o)}
          {o.minCharterCents !== null ? (
            <span className="mt-0.5 block max-w-28 text-xs font-normal text-muted-foreground">
              {minimumWords(o.minCharterCents)}
            </span>
          ) : null}
        </span>
      ),
    }),
    col.display({
      id: "eligibility",
      header: "Eligibility",
      meta: meta(FROM_WIDE, "w-44"),
      cell: ({ row }) => <span className="text-sm">{eligibilityWords(row.original)}</span>,
    }),
    col.display({
      id: "dates",
      header: "Active dates",
      meta: meta(FROM_MD, "w-32 xl:w-36"),
      cell: ({ row }) => <Dates offer={row.original} now={now} />,
    }),
    col.display({
      id: "redemptions",
      header: "Redemptions",
      meta: meta(FROM_MD, "w-28"),
      cell: ({ row }) => <Redemptions offer={row.original} />,
    }),
    col.accessor("booked", {
      header: "Bookings",
      meta: meta(FROM_XL, "w-20", "text-right"),
      cell: (info) => (
        <span className="text-sm font-semibold tabular-nums">
          {info.getValue().toLocaleString("en-US")}
        </span>
      ),
    }),
    col.accessor("status", {
      header: "Status",
      // The last column on a phone, so it takes the table's end padding there.
      meta: {
        headerClassName: "pr-5 max-md:text-right md:w-28 md:pr-2 xl:w-32 xl:pl-6",
        cellClassName: "pr-5 max-md:text-right max-md:align-top md:pr-2 xl:pl-6",
      },
      cell: (info) => {
        const chip = STATUS_CHIP[info.getValue()];
        return <Badge tone={chip.tone}>{chip.label}</Badge>;
      },
    }),
    col.display({
      id: "link",
      header: () => <span className="sr-only">Link</span>,
      meta: meta(FROM_MD, "w-30", "text-right"),
      // A code that has ended has no link worth sending.
      cell: ({ row: { original: o } }) =>
        offerGroup(o.status) === "over" ? null : <CopyOfferLink code={o.code} size="pill-sm" />,
    }),
  ];
}

/**
 * Every offer, under All, Active, Scheduled and Ended (?show=): the active ones first, the newest
 * first in each. The name is the link, for the keyboard; a press anywhere on the row opens it too.
 */
export function OffersTable({ offers, now }: { offers: OfferListItem[]; now: Date }) {
  const router = useRouter();
  const [show, setShow] = useQueryState("show", parseAsStringLiteral(OFFER_GROUPS));
  const columns = useMemo(() => columnsFor(now), [now]);
  const groups = OFFER_GROUPS.map((group) => ({
    group,
    label: LABELS[group],
    offers: offers.filter((o) => offerGroup(o.status) === group),
  }));
  const picked = groups.filter(({ group }) => show === null || group === show);
  return (
    <div className="flex flex-col gap-5">
      <SegmentedPills
        label="Status"
        fill
        options={[
          { value: null, label: "All", count: offers.length },
          ...groups.map((g) => ({ value: g.group, label: g.label, count: g.offers.length })),
        ]}
        value={show}
        onChange={(next) => void setShow(next)}
      />
      <AdminDataTable
        data={picked.flatMap((g) => g.offers)}
        columns={columns}
        onRowClick={(offer) => router.push(`${OFFERS_PATH}/${offer.id}`)}
        emptyTitle={`No ${picked[0].label.toLowerCase()} offers`}
        emptyDescription="Offers with this status appear here."
      />
    </div>
  );
}
