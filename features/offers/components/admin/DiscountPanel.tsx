"use client";

import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { cn } from "@/shared/lib/utils/general-utils";
import { IDS, messageId } from "./field-ids";
import type { OfferFormPart } from "./offer-form-state";

/**
 * The discount: a percentage, or a fixed amount with the smallest charter it's for. One field
 * whichever it is, so the server's refusal of either (a trip took the offer while this page was
 * open) is said under it.
 */
export function DiscountPanel({ draft, set, left, wrong }: OfferFormPart) {
  const percent = draft.discountType === "PERCENT";
  const error = wrong("percentBps") ?? wrong("amountCents");
  const minimumError = wrong("minCharterCents");
  const value = {
    id: IDS.percentBps,
    "aria-invalid": error !== undefined,
    "aria-describedby": messageId(IDS.percentBps),
  };
  return (
    <GlassPanel title="Discount">
      <div
        className={cn("grid items-start gap-4 sm:grid-cols-2", percent ? null : "md:grid-cols-3")}
      >
        <Field label="Discount type">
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
          />
        </Field>
        <Field
          label="Discount value"
          htmlFor={IDS.percentBps}
          required
          error={error}
          hint="Applies to the charter price. Cleaning, add-ons and fees aren't discounted."
        >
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
            hint="Charters below this price don't qualify."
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
      </div>
    </GlassPanel>
  );
}
