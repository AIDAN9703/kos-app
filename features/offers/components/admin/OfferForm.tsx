"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GlassColumns, GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { Bps } from "@/shared/money/types";
import { cleanOfferCode, offerSiteWords } from "../../domain/offer-rules";
import { changeOffer, createOffer } from "../../offers.actions";
import { DiscountPanel } from "./DiscountPanel";
import { IDS, messageId } from "./field-ids";
import { LockedTerms } from "./LockedTerms";
import { LossBar } from "./LossBar";
import { CustomersField, EligibilityField, UsageLimitField } from "./offer-fields";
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
  suggestedLastDay,
  type OfferDraft,
  type OfferField,
  type OfferFieldErrors,
  type OfferFormPart,
} from "./offer-form-state";
import { OfferSummary } from "./OfferSummary";
import { OFFERS_PATH, type DraftOffer } from "./offer-words";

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

/** Two fields side by side from sm, and the fields stacked in one of its columns. */
const PAIR = "grid items-start gap-4 sm:grid-cols-2";
const STACK = "flex min-w-0 flex-col gap-4";

/**
 * Create an offer, and edit one: a panel for each part of it, the Summary filling in beside them,
 * and a bar that stays at the bottom with what's missing and the one gold button. The button is
 * never greyed out: while something is missing it goes there. A discount that loses KOS money
 * turns the bar into the page's amber block (LossBar) and takes a second press.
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

  const locked = edited?.locked ?? false;
  const code = cleanOfferCode(draft.code);
  const errors = offerErrors(draft);
  const offer = draftOffer(draft, now, edited);
  const example = locked ? null : draftExample(draft, serviceFeeBps);
  const changed = JSON.stringify(fieldsOf(draft)) !== JSON.stringify(fieldsOf(start));
  const loses = example !== null && example.losesMoney && !(edited && sameDeal(draft, start));

  /** What to say under a field: the server's answer, or our own once they've left it or pressed. */
  function wrong(field: OfferField): string | undefined {
    if (refused[field]) return refused[field];
    const blank = missingFields(draft).some((missing) => missing.field === field);
    return pressed || (visited.has(field) && !blank) ? errors[field] : undefined;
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

  const codeError = wrong("code") ?? (/[^A-Z0-9]/.test(code) ? errors.code : undefined);
  // An end date before the start is plain to see, so it's said at once.
  const endError = refused.bookBy ?? errors.bookBy;
  const part: OfferFormPart = { draft, set, left, wrong };

  const name = (
    <Field label="Offer name" htmlFor={IDS.name} error={wrong("name")} hint="Internal only.">
      <Input
        id={IDS.name}
        value={draft.name}
        placeholder="Same as promo code"
        onChange={(e) => set({ name: e.target.value }, "name")}
        onBlur={left("name")}
        autoComplete="off"
        aria-invalid={wrong("name") !== undefined}
        aria-describedby={messageId(IDS.name)}
      />
    </Field>
  );

  return (
    <>
      <GlassColumns
        sticky
        sideLabel="Summary"
        side={
          <OfferSummary offer={offer} saved={edited !== undefined} example={example} now={now} />
        }
      >
        {/* The margin keeps whatever is gone to, or tabbed to, clear of the bar at the bottom. */}
        <div className="flex flex-col gap-5 [&_:is(input,button)]:scroll-mb-48">
          {locked && edited ? (
            <>
              <LockedTerms offer={offer} offerId={edited.id} />
              <GlassPanel title="Details">
                <div className={PAIR}>
                  <div className={STACK}>
                    {name}
                    <CustomersField {...part} />
                  </div>
                  <UsageLimitField {...part} used={edited.used} />
                </div>
              </GlassPanel>
            </>
          ) : (
            <>
              <DiscountPanel {...part} />
              <GlassPanel title="Details">
                <div className={PAIR}>
                  <Field
                    label="Promo code"
                    htmlFor={IDS.code}
                    error={codeError}
                    hint="4 to 20 letters and numbers. Customers enter it at checkout."
                  >
                    <Input
                      id={IDS.code}
                      value={draft.code}
                      // Shown in capitals; the spaces go as they type.
                      onChange={(e) => set({ code: e.target.value.replace(/\s/g, "") }, "code")}
                      onBlur={left("code")}
                      placeholder="HOLIDAY"
                      className="uppercase"
                      autoCapitalize="characters"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-invalid={codeError !== undefined}
                      aria-describedby={messageId(IDS.code)}
                    />
                  </Field>
                  {name}
                </div>
              </GlassPanel>
              <GlassPanel title="Eligibility and usage">
                <div className={PAIR}>
                  <div className={STACK}>
                    <EligibilityField {...part} />
                    <CustomersField {...part} />
                  </div>
                  <UsageLimitField {...part} used={edited?.used} />
                </div>
              </GlassPanel>
            </>
          )}

          <GlassPanel title="Active dates">
            <div className={PAIR}>
              <Field label="Start date" htmlFor={IDS.startsOn} error={wrong("startsOn")}>
                <DatePicker
                  id={IDS.startsOn}
                  value={draft.startsOn}
                  onChange={(startsOn) => set({ startsOn }, "startsOn", "bookBy")}
                  invalid={wrong("startsOn") !== undefined}
                  aria-describedby={messageId(IDS.startsOn)}
                />
              </Field>
              <Field
                label="End date"
                htmlFor={IDS.bookBy}
                error={endError}
                hint={draft.bookBy ? "Last day to book. The charter can be later." : undefined}
                aside={
                  // -my-0.5: a 24px target on a 20px line, so both dates stay level.
                  <label className="-my-0.5 flex min-h-6 cursor-pointer items-center gap-2 text-meta">
                    <Checkbox
                      checked={draft.bookBy === null}
                      onCheckedChange={(none) =>
                        set({ bookBy: none ? null : suggestedLastDay(draft.startsOn) }, "bookBy")
                      }
                    />
                    No end date
                  </label>
                }
              >
                <DatePicker
                  id={IDS.bookBy}
                  value={draft.bookBy}
                  placeholder="None"
                  onChange={(bookBy) => set({ bookBy }, "bookBy")}
                  invalid={endError !== undefined}
                  aria-describedby={messageId(IDS.bookBy)}
                />
              </Field>
            </div>
            {edited?.emailed && draft.bookBy !== start.bookBy ? (
              <Notice tone="note" role="status">
                Emails already sent with {offer.code} show the previous end date.
              </Notice>
            ) : null}
          </GlassPanel>

          <GlassPanel title="Visibility">
            <div className="flex items-start justify-between gap-5">
              <div className="min-w-0">
                <label htmlFor={IDS.showOnSite} className="text-sm font-medium">
                  Show on website
                </label>
                <p
                  id={messageId(IDS.showOnSite)}
                  className="mt-1 text-xs leading-relaxed text-pretty text-muted-foreground"
                >
                  {siteHint(offer, now)}
                </p>
              </div>
              <Switch
                id={IDS.showOnSite}
                checked={draft.showOnSite}
                onCheckedChange={(showOnSite) => set({ showOnSite }, "showOnSite")}
                aria-describedby={messageId(IDS.showOnSite)}
              />
            </div>
          </GlassPanel>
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
        <div className="glass-panel sticky bottom-0 z-30 mt-5 flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:pl-5">
          <div
            aria-live="polite"
            className="min-w-0 text-sm text-muted-foreground max-sm:px-2 max-sm:pt-1"
          >
            <p>
              {leftToDo(draft) ??
                (!edited ? "All sections complete" : changed ? "Unsaved changes" : "No changes")}
            </p>
            {failure ? (
              <p role="alert" className="font-semibold text-destructive">
                {failure}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-2 max-sm:*:flex-1">
            <Button asChild variant="glass" size="pill">
              <Link href={edited ? `${OFFERS_PATH}/${edited.id}` : (campaignHref ?? OFFERS_PATH)}>
                Cancel
              </Link>
            </Button>
            <Button
              ref={mainButton}
              type="button"
              size="pill"
              disabled={saving}
              onClick={() => void press()}
            >
              {saving ? "Saving…" : edited ? "Save changes" : "Create offer"}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

/** What visitors would read, or who can use it otherwise. */
function siteHint(offer: DraftOffer, now: Date): string {
  if (!offer.showOnSite) return "Only customers with the promo code or link can use it.";
  const readers = offer.openTo === "PICKED" ? "the selected customers" : "visitors";
  const ready = offer.code !== "" && (offer.percentBps !== null || offer.amountCents !== null);
  return ready
    ? `Shows ${readers} “${offerSiteWords(offer, now)}”`
    : `Shows ${readers} the promo code and its discount.`;
}
