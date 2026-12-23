"use client";

import Link from "next/link";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { daysWords, OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Choices } from "./choices";

const NONE = "none";

/**
 * The offer in an email, a campaign's or the welcome email's: none, or one that's on or coming up.
 * The one it already has stays in the list even when it can't be picked any more, so it's plain
 * what's in the email.
 */
export function OfferPicker({
  id,
  offers,
  current,
  value,
  onChange,
  onMakeNew,
  now,
  error,
}: {
  id: string;
  /** The ones that can go in an email (getCampaignOffers). */
  offers: CampaignOffer[];
  /** The one saved with it. */
  current: CampaignOffer | null;
  value: string | null;
  onChange: (offerId: string | null) => void;
  /** What Make a new offer does where something has to be saved first; else it only goes there. */
  onMakeNew?: () => void;
  now: Date;
  error?: string | null;
}) {
  const can = useAdminCan();
  const shown = current && !offers.some((o) => o.id === current.id) ? [current, ...offers] : offers;
  const mayMake = ADMIN_PAGE_ACCESS.editOffer.some((request) => can(request));
  return (
    <div className="flex flex-col gap-3">
      <Choices
        id={id}
        label="The offer in the email"
        value={value ?? NONE}
        onChange={(picked) => onChange(picked === NONE ? null : picked)}
        describedBy={error ? `${id}-message` : undefined}
        options={[
          { value: NONE, content: <span className="font-semibold">No offer</span> },
          ...shown.map((o) => ({
            value: o.id,
            content: (
              <>
                <Badge tone="offer">{o.code}</Badge>
                <span className="min-w-0 font-semibold wrap-anywhere">{o.gives}</span>
                <span className="text-meta sm:ml-auto">{daysWords(o, now)}</span>
              </>
            ),
          })),
        ]}
      />
      {error ? (
        <p id={`${id}-message`} role="alert" className="text-meta text-destructive">
          {error}
        </p>
      ) : null}
      {mayMake ? (
        onMakeNew ? (
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            className="self-start"
            onClick={onMakeNew}
          >
            Make a new offer
          </Button>
        ) : (
          <Button asChild variant="glass" size="pill-sm" className="self-start">
            <Link href={`${OFFERS_PATH}/new`}>Make a new offer</Link>
          </Button>
        )
      ) : shown.length === 0 ? (
        <p className="text-meta">There&apos;s no offer on now. An admin makes them.</p>
      ) : null}
    </div>
  );
}
