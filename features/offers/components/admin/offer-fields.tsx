"use client";

import { SegmentedPills } from "@/shared/admin/filters";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { OFFER_OPEN_TO, type OfferOpenTo } from "@/shared/domain/values";
import { IDS, messageId } from "./field-ids";
import { GuestsPicker } from "./GuestsPicker";
import type { OfferFormPart } from "./offer-form-state";
import { ELIGIBILITY } from "./offer-words";

/** The offer form's fields that sit in one panel for a new offer and in another for a locked one. */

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

/** The customers of an offer for specific ones; nothing for the others. */
export function CustomersField({ draft, set, wrong }: OfferFormPart) {
  if (draft.openTo !== "PICKED") return null;
  const error = wrong("pickedCustomerIds");
  return (
    <Field label="Customers" htmlFor={IDS.pickedCustomerIds} error={error}>
      <GuestsPicker
        id={IDS.pickedCustomerIds}
        picked={draft.picked}
        onChange={(picked) => set({ picked }, "pickedCustomerIds")}
        invalid={error !== undefined}
      />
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
    <div className="flex flex-wrap items-start gap-4">
      <Field label="Usage limit" hint="One use per customer.">
        <SegmentedPills
          label="Usage limit"
          options={[
            { value: "none", label: "Unlimited" },
            { value: "some", label: "Limited" },
          ]}
          value={draft.limit === null ? "none" : "some"}
          onChange={(pick) =>
            set({ limit: pick === "none" ? null : (draft.limit ?? "") }, "maxUses")
          }
        />
      </Field>
      {draft.limit !== null ? (
        <Field
          label="Total uses"
          htmlFor={IDS.maxUses}
          required
          error={error}
          hint={used > 0 ? `${used} redeemed so far.` : undefined}
          className="min-w-28 flex-1"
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
    </div>
  );
}
