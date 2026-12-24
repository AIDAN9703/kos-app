"use client";

import { useRef } from "react";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { daysWords } from "@/features/offers/components/admin/offer-words";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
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
const NEW = "new";

/**
 * The offer in an email, a campaign's or the welcome email's: none, or one that's active or
 * scheduled, with its terms under it. The one it already has stays in the list even when it can't
 * be picked any more, so it's plain what's in the email. For who may create one, the list ends
 * with New offer, which opens the form and is never the picked value.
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
  /** Opens the form for a new one. */
  onCreate: () => void;
  now: Date;
  error?: string | null;
  /** The amber block's rows that say what's wrong with it (`stopsAbout`): it's only outlined here. */
  stoppedBy?: string;
}) {
  const can = useAdminCan();
  const open = useRef(false);
  const shown = current && !offers.some((o) => o.id === current.id) ? [current, ...offers] : offers;
  const picked = shown.find((o) => o.id === value) ?? null;
  const mayCreate = ADMIN_PAGE_ACCESS.editOffer.some((request) => can(request));

  function pick(next: string) {
    if (next === NEW) {
      // Typing on the closed list picks from it as well: a letter must not leave the page.
      if (open.current) onCreate();
    } else if (next) onChange(next === NONE ? null : next);
  }

  let hint: string | undefined;
  if (picked) hint = `${picked.gives}. ${daysWords(picked, now)}.`;
  else if (shown.length === 0 && !mayCreate) {
    hint = "No offers are active. An admin can create one.";
  }

  return (
    <Field label="Promo code" htmlFor={id} error={error} hint={hint}>
      <Select
        value={picked?.id ?? NONE}
        onValueChange={pick}
        onOpenChange={(opened) => {
          open.current = opened;
        }}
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
          {mayCreate ? (
            <>
              <div aria-hidden className="-mx-1 my-1 h-px bg-border" />
              <SelectItem value={NEW}>New offer</SelectItem>
            </>
          ) : null}
        </SelectContent>
      </Select>
    </Field>
  );
}
