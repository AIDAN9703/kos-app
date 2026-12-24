"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormBar } from "@/shared/admin/components/FormBar";
import { GlassColumns, GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { Bps } from "@/shared/money/types";
import { changeOffer, createOffer } from "../../offers.actions";
import { IDS } from "./field-ids";
import { LockedTerms } from "./LockedTerms";
import { LossBar } from "./LossBar";
import {
  CodeField,
  CustomersField,
  DateFields,
  DiscountFields,
  EligibilityField,
  FieldRow,
  NameField,
  UsageLimitField,
  WebsiteField,
} from "./offer-fields";
import {
  draftExample,
  draftOffer,
  fieldsOf,
  firstWrong,
  leftToDo,
  missingFields,
  offerErrors,
  refusedFields,
  sameDeal,
  saidAtOnce,
  type OfferDraft,
  type OfferField,
  type OfferFieldErrors,
  type OfferFormPart,
} from "./offer-form-state";
import { OfferSummary } from "./OfferSummary";
import { OFFERS_PATH } from "./offer-words";

/** An offer being changed: what it is now, and what has already happened with it. */
export interface EditedOffer {
  id: string;
  /** A trip has it, or people were emailed it: the code, the discount and the eligibility are fixed. */
  locked: boolean;
  /** People were emailed it, its end date too. */
  emailed: boolean;
  turnedOff: boolean;
  used: number;
}

/**
 * Create an offer, and edit one: what it is and when it can be used, the Summary filling in beside
 * them, and a bar that stays at the bottom with what's missing and the one gold button, which Enter
 * in a field presses too. The button is never greyed out: while something is missing it goes there.
 * A discount that loses KOS money turns the bar into the page's amber block (LossBar) and takes a
 * second press. Once an offer is locked, one panel holds what can still change.
 */
export function OfferForm({
  start,
  edited,
  campaignHref = null,
  serviceFeeBps,
  now,
}: {
  start: OfferDraft;
  /** Left out for a new one. */
  edited?: EditedOffer;
  /** The draft campaign a new one is made for: it goes back there, and into the email. */
  campaignHref?: string | null;
  serviceFeeBps: Bps;
  now: Date;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [draft, setDraft] = useState(start);
  /** The button was pressed: everything wrong shows, not only what they've been through. */
  const [pressed, setPressed] = useState(false);
  const [visited, setVisited] = useState<ReadonlySet<OfferField>>(new Set());
  const [refused, setRefused] = useState<OfferFieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const mainButton = useRef<HTMLButtonElement>(null);
  // A save that failed with no field to go to: the bar is back, and so is the focus.
  useEffect(() => {
    if (failure !== null) mainButton.current?.focus();
  }, [failure]);

  const errors = offerErrors(draft);
  const offer = draftOffer(draft, now, edited);
  const example = edited?.locked ? null : draftExample(draft, serviceFeeBps);
  const changed = JSON.stringify(fieldsOf(draft)) !== JSON.stringify(fieldsOf(start));
  const loses = example !== null && example.losesMoney && !(edited && sameDeal(draft, start));

  /** What to say under a field: the server's answer, or our own once they've left it or pressed. */
  function wrong(field: OfferField): string | undefined {
    if (refused[field]) return refused[field];
    const blank = missingFields(draft).some((missing) => missing.field === field);
    const due = pressed || (visited.has(field) && !blank) || saidAtOnce(draft, field);
    return due ? errors[field] : undefined;
  }

  function set(change: Partial<OfferDraft>, ...fields: OfferField[]) {
    setDraft((d) => ({ ...d, ...change }));
    setAsking(false);
    setFailure(null);
    setRefused((r) =>
      Object.fromEntries(Object.entries(r).filter(([f]) => !fields.includes(f as OfferField)))
    );
  }

  const left = (field: OfferField) => () => setVisited((v) => new Set(v).add(field));

  function goTo(field: OfferField) {
    const at = document.getElementById(IDS[field]);
    at?.focus({ preventScroll: true });
    at?.scrollIntoView({ block: "center" });
  }

  async function press(second = false) {
    setPressed(true);
    setFailure(null);
    const first = firstWrong(errors);
    if (first) return goTo(first);
    if (loses && !second) return setAsking(true);

    setSaving(true);
    const fields = fieldsOf(draft);
    const result = await (
      edited ? changeOffer({ offerId: edited.id, fields }) : createOffer(fields)
    ).catch(() => null);
    if (result?.success) {
      const id = edited?.id ?? (result.data as { offerId: string }).offerId;
      if (edited) toast({ title: "Offer saved" });
      // The button stays busy until the next page is up.
      if (campaignHref) return router.push(`${campaignHref}?offer=${id}`);
      return router.push(`${OFFERS_PATH}/${id}${edited ? "" : "?made=1"}`);
    }
    setSaving(false);
    setAsking(false);
    const under = refusedFields(result?.fieldErrors ?? {});
    setRefused(under);
    const refusedField = firstWrong(under);
    if (refusedField) goTo(refusedField);
    else setFailure(result?.error ?? "Couldn't reach the server. Try again.");
  }

  const part: OfferFormPart = { draft, set, left, wrong };

  return (
    <form
      noValidate
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        void press();
      }}
    >
      <GlassColumns
        sticky
        sideLabel="Summary"
        side={
          <OfferSummary offer={offer} saved={edited !== undefined} example={example} now={now} />
        }
      >
        {/* The margin keeps whatever is gone to, or tabbed to, clear of the bar at the bottom. */}
        <div className="flex flex-col gap-5 [&_:is(input,button)]:scroll-mb-48">
          {edited?.locked ? (
            <>
              <LockedTerms offer={offer} offerId={edited.id} />
              <GlassPanel title="Offer details">
                <DateFields {...part} />
                {edited.emailed && draft.bookBy !== start.bookBy ? (
                  <Notice tone="note" role="status">
                    Emails already sent with {offer.code} show the previous end date.
                  </Notice>
                ) : null}
                <FieldRow>
                  <NameField {...part} />
                  <UsageLimitField {...part} used={edited.used} />
                </FieldRow>
                <CustomersField {...part} />
                <WebsiteField {...part} offer={offer} now={now} />
              </GlassPanel>
            </>
          ) : (
            <>
              <GlassPanel title="Offer details">
                <FieldRow>
                  <CodeField {...part} autoFocus={!edited} />
                  <NameField {...part} />
                </FieldRow>
                <DiscountFields {...part} />
              </GlassPanel>
              <GlassPanel title="Availability">
                <DateFields {...part} />
                <FieldRow>
                  <EligibilityField {...part} />
                  <UsageLimitField {...part} used={edited?.used} />
                </FieldRow>
                <CustomersField {...part} />
                <WebsiteField {...part} offer={offer} now={now} />
              </GlassPanel>
            </>
          )}
        </div>
      </GlassColumns>

      {asking && example ? (
        <LossBar
          example={example}
          saving={saving}
          action={edited ? "Save anyway" : "Create anyway"}
          onAccept={() => void press(true)}
          onEdit={() => {
            setAsking(false);
            goTo("percentBps");
          }}
        />
      ) : (
        <FormBar
          status={
            <>
              <p aria-live="polite">
                {leftToDo(draft, refused) ??
                  (!edited ? "All sections complete" : changed ? "Unsaved changes" : "No changes")}
              </p>
              {failure ? (
                <p role="alert" className="font-semibold text-destructive">
                  {failure}
                </p>
              ) : null}
            </>
          }
        >
          <Button asChild variant="glass" size="pill">
            <Link href={edited ? `${OFFERS_PATH}/${edited.id}` : (campaignHref ?? OFFERS_PATH)}>
              Cancel
            </Link>
          </Button>
          <Button ref={mainButton} type="submit" size="pill" disabled={saving}>
            {saving ? "Saving…" : edited ? "Save changes" : "Create offer"}
          </Button>
        </FormBar>
      )}
    </form>
  );
}
