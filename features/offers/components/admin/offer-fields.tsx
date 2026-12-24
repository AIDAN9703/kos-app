"use client";

import type { ReactNode } from "react";
import { SegmentedPills } from "@/shared/admin/filters";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { OFFER_OPEN_TO, type OfferOpenTo } from "@/shared/domain/values";
import { offerSiteWords } from "../../domain/offer-rules";
import { IDS, messageId } from "./field-ids";
import { GuestsPicker } from "./GuestsPicker";
import { suggestedLastDay, type OfferFormPart } from "./offer-form-state";
import { ELIGIBILITY, type DraftOffer } from "./offer-words";

/** The offer form's fields, each with its label, its hint and what's wrong with it. */

/** One row of a panel: two columns from sm. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="grid items-start gap-4 sm:grid-cols-2">{children}</div>;
}

/** Two short fields in one column of a row, one over the other when it's too narrow for both. */
function Halves({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-start gap-4 *:min-w-42 *:flex-1">{children}</div>;
}

/** The pills are 4px shorter than a field: this keeps them, and the lines under them, level. */
const LEVEL = "my-0.5";

/** What customers type. The first thing a new offer asks for, so there it has the focus. */
export function CodeField({
  draft,
  set,
  left,
  wrong,
  autoFocus,
}: OfferFormPart & { autoFocus: boolean }) {
  const error = wrong("code");
  return (
    <Field label="Promo code" htmlFor={IDS.code} required error={error}>
      <Input
        id={IDS.code}
        value={draft.code}
        // Shown in capitals; the spaces go as they type.
        onChange={(e) => set({ code: e.target.value.replace(/\s/g, "") }, "code")}
        onBlur={left("code")}
        autoFocus={autoFocus}
        placeholder="HOLIDAY"
        className="uppercase"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={error !== undefined}
        aria-describedby={messageId(IDS.code)}
      />
    </Field>
  );
}

/** What the team calls it. */
export function NameField({ draft, set, left, wrong }: OfferFormPart) {
  const error = wrong("name");
  return (
    <Field label="Offer name" htmlFor={IDS.name} error={error}>
      <Input
        id={IDS.name}
        value={draft.name}
        placeholder="Same as promo code"
        onChange={(e) => set({ name: e.target.value }, "name")}
        onBlur={left("name")}
        aria-invalid={error !== undefined}
        aria-describedby={messageId(IDS.name)}
      />
    </Field>
  );
}

/** The hint under the type describes the value too. */
const APPLIES = "offer-applies";

/**
 * The discount: a percentage, or a fixed amount with the smallest charter it's for, in the same
 * row. One value field whichever it is, so the server's refusal of either (a trip took the offer
 * while this page was open) is said under it.
 */
export function DiscountFields({ draft, set, left, wrong }: OfferFormPart) {
  const percent = draft.discountType === "PERCENT";
  const error = wrong("percentBps") ?? wrong("amountCents");
  const minimumError = wrong("minCharterCents");
  const value = {
    id: IDS.percentBps,
    "aria-invalid": error !== undefined,
    "aria-describedby": `${APPLIES} ${messageId(IDS.percentBps)}`,
  };
  return (
    <FieldRow>
      <Field
        label="Discount type"
        hint={
          <span id={APPLIES}>Applies to the charter price, not cleaning, add-ons or fees.</span>
        }
      >
        <SegmentedPills
          label="Discount type"
          options={[
            { value: "PERCENT", label: "Percentage" },
            { value: "DOLLARS", label: "Fixed amount" },
          ]}
          value={draft.discountType}
          onChange={(discountType) =>
            set({ discountType }, "percentBps", "amountCents", "minCharterCents")
          }
          className={LEVEL}
        />
      </Field>
      <Halves>
        <Field label="Discount value" htmlFor={IDS.percentBps} required error={error}>
          {percent ? (
            <div className="relative">
              <Input
                {...value}
                inputMode="decimal"
                // pr-9: room for the %.
                className="pr-9 tabular-nums"
                value={draft.percent}
                placeholder="10"
                onChange={(e) => set({ percent: e.target.value }, "percentBps")}
                onBlur={left("percentBps")}
              />
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-muted-foreground"
              >
                %
              </span>
            </div>
          ) : (
            <MoneyInput
              {...value}
              value={draft.amount}
              placeholder="200"
              onChange={(e) => set({ amount: e.target.value }, "percentBps", "amountCents")}
              onBlur={left("amountCents")}
            />
          )}
        </Field>
        {percent ? null : (
          <Field
            label="Minimum charter price"
            htmlFor={IDS.minCharterCents}
            required
            error={minimumError}
          >
            <MoneyInput
              id={IDS.minCharterCents}
              value={draft.minimum}
              placeholder="2,000"
              onChange={(e) => set({ minimum: e.target.value }, "minCharterCents")}
              onBlur={left("minCharterCents")}
              aria-invalid={minimumError !== undefined}
              aria-describedby={messageId(IDS.minCharterCents)}
            />
          </Field>
        )}
      </Halves>
    </FieldRow>
  );
}

/** Its first and last day. */
export function DateFields({ draft, set, wrong }: OfferFormPart) {
  const startError = wrong("startsOn");
  const endError = wrong("bookBy");
  return (
    <FieldRow>
      <Field label="Start date" htmlFor={IDS.startsOn} error={startError}>
        <DatePicker
          id={IDS.startsOn}
          value={draft.startsOn}
          onChange={(startsOn) => set({ startsOn }, "startsOn", "bookBy")}
          invalid={startError !== undefined}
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
    </FieldRow>
  );
}

/** Who may redeem it. */
export function EligibilityField({ draft, set, wrong }: OfferFormPart) {
  const error = wrong("openTo");
  return (
    <Field label="Eligibility" htmlFor={IDS.openTo} error={error}>
      <Select
        value={draft.openTo}
        // Radix gives "" when it resets itself; that's nobody's choice.
        onValueChange={(v) => v && set({ openTo: v as OfferOpenTo }, "openTo", "pickedCustomerIds")}
      >
        <SelectTrigger
          id={IDS.openTo}
          aria-invalid={error !== undefined}
          aria-describedby={messageId(IDS.openTo)}
        >
          {/* The words as children: Radix fills SelectValue only after hydration. */}
          <SelectValue>{ELIGIBILITY[draft.openTo]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {OFFER_OPEN_TO.map((value) => (
            <SelectItem key={value} value={value}>
              {ELIGIBILITY[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Unlimited, or a total beside it. */
export function UsageLimitField({
  draft,
  set,
  left,
  wrong,
  used = 0,
}: OfferFormPart & {
  /** Its redemptions so far, once it's saved. */
  used?: number;
}) {
  const error = wrong("maxUses");
  return (
    <Halves>
      <Field label="Usage limit" hint="One use per customer.">
        <SegmentedPills
          label="Usage limit"
          options={[
            { value: "none", label: "Unlimited" },
            { value: "some", label: "Limited" },
          ]}
          value={draft.limited ? "some" : "none"}
          onChange={(pick) => set({ limited: pick === "some" }, "maxUses")}
          className={LEVEL}
        />
      </Field>
      {draft.limited ? (
        <Field
          label="Total uses"
          htmlFor={IDS.maxUses}
          required
          error={error}
          hint={used > 0 ? `${used} redeemed so far.` : undefined}
        >
          <Input
            id={IDS.maxUses}
            inputMode="numeric"
            value={draft.limit}
            placeholder="50"
            onChange={(e) => set({ limit: e.target.value }, "maxUses")}
            onBlur={left("maxUses")}
            aria-invalid={error !== undefined}
            aria-describedby={messageId(IDS.maxUses)}
          />
        </Field>
      ) : null}
    </Halves>
  );
}

/** The customers of an offer for specific ones, the width of the panel; nothing for the others. */
export function CustomersField({ draft, set, wrong }: OfferFormPart) {
  if (draft.openTo !== "PICKED") return null;
  const error = wrong("pickedCustomerIds");
  return (
    <Field label="Customers" htmlFor={IDS.pickedCustomerIds} required error={error}>
      <GuestsPicker
        id={IDS.pickedCustomerIds}
        picked={draft.picked}
        onChange={(picked) => set({ picked }, "pickedCustomerIds")}
        invalid={error !== undefined}
      />
    </Field>
  );
}

/** Whether the website shows it: a panel's last row, under a hairline. */
export function WebsiteField({
  draft,
  set,
  offer,
  now,
}: OfferFormPart & { offer: DraftOffer; now: Date }) {
  return (
    <div className="flex items-start justify-between gap-5 border-t border-border pt-4">
      <div className="min-w-0">
        <label htmlFor={IDS.showOnSite} className="block text-sm font-medium">
          Show on website
        </label>
        <p
          id={messageId(IDS.showOnSite)}
          className="mt-0.5 text-xs leading-relaxed text-pretty text-muted-foreground"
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
  );
}

/** Off: who can use it. On: it comes off by itself, so nobody has to type it. */
function siteHint(offer: DraftOffer, now: Date): string {
  if (!offer.showOnSite) return "Only customers with the promo code or link can use it.";
  const [applied, readers] =
    offer.openTo === "PICKED"
      ? ["Applied automatically for selected customers once they sign in.", "They"]
      : ["Applied automatically to eligible online bookings.", "Visitors"];
  const ready = offer.code !== "" && (offer.percentBps !== null || offer.amountCents !== null);
  return ready ? `${applied} ${readers} see “${offerSiteWords(offer, now)}”` : applied;
}
