"use client";

import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { BigChoices, DEAL_ID, IDS, messageId, Question } from "./form-parts";
import type { DealChoice, OfferDraft, OfferField } from "./offer-form-state";

const DEALS: { value: DealChoice; label: string; line: string }[] = [
  { value: "FIVE", label: "5%", line: "off the charter" },
  { value: "TEN", label: "10%", line: "off the charter" },
  { value: "PERCENT", label: "%", line: "Another percent" },
  { value: "DOLLARS", label: "$", line: "A dollar amount" },
];

/**
 * What they get: four tiles, then the percent or the dollars typed. What's wrong with a percent is
 * said under the tiles unless its own box is open: 5% and 10% have none, and the server can refuse
 * them too (a trip took the offer while this page was open).
 */
export function DealQuestion({
  draft,
  set,
  left,
  wrong,
}: {
  draft: OfferDraft;
  set: (change: Partial<OfferDraft>, ...fields: OfferField[]) => void;
  /** They've been through the field. */
  left: (field: OfferField) => () => void;
  /** What to say under it. */
  wrong: (field: OfferField) => string | undefined;
}) {
  const wrongTile = draft.deal === "PERCENT" ? undefined : wrong("percentBps");
  return (
    <Question
      id={DEAL_ID}
      title="What do they get?"
      error={wrongTile}
      hint="Cleaning, add-ons and fees stay full price."
    >
      <BigChoices
        id={DEAL_ID}
        label="What do they get?"
        figures
        options={DEALS}
        value={draft.deal}
        onChange={(deal) => set({ deal }, "percentBps", "amountCents", "minCharterCents")}
        invalid={wrongTile !== undefined}
      />
      {draft.deal === "PERCENT" ? (
        <Field
          label="What percent?"
          htmlFor={IDS.percentBps}
          error={wrong("percentBps")}
          hint="1 to 50."
        >
          <Input
            id={IDS.percentBps}
            inputMode="decimal"
            className="sm:w-48"
            value={draft.percent}
            placeholder="7.5"
            onChange={(e) => set({ percent: e.target.value }, "percentBps")}
            onBlur={left("percentBps")}
            aria-invalid={wrong("percentBps") !== undefined}
            aria-describedby={messageId(IDS.percentBps)}
          />
        </Field>
      ) : null}
      {draft.deal === "DOLLARS" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How much off?" htmlFor={IDS.amountCents} error={wrong("amountCents")}>
            <MoneyInput
              id={IDS.amountCents}
              value={draft.amount}
              placeholder="200"
              onChange={(e) => set({ amount: e.target.value }, "amountCents")}
              onBlur={left("amountCents")}
              aria-invalid={wrong("amountCents") !== undefined}
              aria-describedby={messageId(IDS.amountCents)}
            />
          </Field>
          <Field
            label="On charters of at least"
            htmlFor={IDS.minCharterCents}
            error={wrong("minCharterCents")}
            hint="So a small charter doesn't lose money."
          >
            <MoneyInput
              id={IDS.minCharterCents}
              value={draft.minimum}
              placeholder="2000"
              onChange={(e) => set({ minimum: e.target.value }, "minCharterCents")}
              onBlur={left("minCharterCents")}
              aria-invalid={wrong("minCharterCents") !== undefined}
              aria-describedby={messageId(IDS.minCharterCents)}
            />
          </Field>
        </div>
      ) : null}
    </Question>
  );
}
