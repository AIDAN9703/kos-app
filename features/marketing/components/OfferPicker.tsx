"use client";

import Link from "next/link";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { daysWords, OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";

const NONE = "none";
const NO_OFFER = "No offer";
const NEW = "New offer";
/** As tall as the control, and beside it: down by the height of the label over that. */
const BESIDE = "h-11 sm:mt-6.5";

/**
 * The offer in an email, a campaign's or the welcome email's: none, or one that's active or
 * scheduled, with its code, discount and dates under it. The one it already has stays in the list
 * even when it can't be picked any more, so it's plain what's in the email.
 */
export function OfferPicker({
  id,
  offers,
  current,
  value,
  onChange,
  onCreate,
  now,
  error,
  stoppedBy,
}: {
  id: string;
  /** The ones that can go in an email (getCampaignOffers). */
  offers: CampaignOffer[];
  /** The one saved with it. */
  current: CampaignOffer | null;
  value: string | null;
  onChange: (offerId: string | null) => void;
  /** What New offer does where something has to be saved first; else it only goes there. */
  onCreate?: () => void;
  now: Date;
  error?: string | null;
  /** The amber block's rows that say what's wrong with it (`stopsAbout`): it's only outlined here. */
  stoppedBy?: string;
}) {
  const can = useAdminCan();
  const shown = current && !offers.some((o) => o.id === current.id) ? [current, ...offers] : offers;
  const picked = shown.find((o) => o.id === value) ?? null;
  const mayCreate = ADMIN_PAGE_ACCESS.editOffer.some((request) => can(request));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 max-sm:flex-col">
        <div className="min-w-0 flex-1">
          <Field
            label="Promo code"
            htmlFor={id}
            error={error}
            hint={
              shown.length === 0 && !mayCreate
                ? "No offers are active. An admin can create one."
                : undefined
            }
          >
            <Select
              value={picked?.id ?? NONE}
              onValueChange={(next) => next && onChange(next === NONE ? null : next)}
            >
              <SelectTrigger
                id={id}
                aria-invalid={!!error || !!stoppedBy}
                aria-describedby={error || !stoppedBy ? `${id}-message` : stoppedBy}
              >
                {/* The words as children: Radix fills SelectValue only after hydration. */}
                <SelectValue>{picked?.code ?? NO_OFFER}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{NO_OFFER}</SelectItem>
                {shown.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    <span className="font-medium">{o.code}</span>{" "}
                    <span className="text-muted-foreground">{o.gives}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {!mayCreate ? null : onCreate ? (
          <Button type="button" variant="glass" size="pill" className={BESIDE} onClick={onCreate}>
            {NEW}
          </Button>
        ) : (
          <Button asChild variant="glass" size="pill" className={BESIDE}>
            <Link href={`${OFFERS_PATH}/new`}>{NEW}</Link>
          </Button>
        )}
      </div>
      {picked ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
          <Badge tone="offer">{picked.code}</Badge>
          <span className="min-w-0 font-medium wrap-anywhere">{picked.gives}</span>
          <span className="text-[13px] text-muted-foreground sm:ml-auto">
            {daysWords(picked, now)}
          </span>
        </div>
      ) : null}
    </div>
  );
}
