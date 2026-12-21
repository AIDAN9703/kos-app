"use client";

import { Checkbox } from "@/shared/components/ui/checkbox";
import { Switch } from "@/shared/components/ui/switch";
import { centsToDollars, dollarsToCents } from "@/shared/lib/utils/money-utils";
import { addOnCategoryLabel } from "@/features/add-ons/add-on.constants";
import type { AddOnListItem } from "@/features/add-ons/add-on.types";
import type { BoatAddOnAssignmentInput } from "@/features/boats/boat.validation";
import { RowField } from "@/shared/components/EditRow";
import { MoneyInput } from "@/shared/components/ui/money-input";

interface BoatAddOnsProps {
  value: BoatAddOnAssignmentInput[];
  onChange: (next: BoatAddOnAssignmentInput[]) => void;
  availableAddOns: AddOnListItem[];
  /**
   * Show and change each add-on's cost to KOS (boat:edit-rates, by someone
   * who sees costs). Without it the field isn't shown, and the save keeps
   * the costs the boat has (updateBoat).
   */
  costs?: boolean;
  /**
   * Change each add-on's guest price and "Included at no charge"
   * (boat:edit-rates: the rate card). Without it they show but can't be
   * changed, and the save keeps the boat's (updateBoat).
   */
  prices?: boolean;
}

export function BoatAddOns({
  value = [],
  onChange,
  availableAddOns,
  costs = true,
  prices = true,
}: BoatAddOnsProps) {
  if (availableAddOns.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No add-ons yet. Create them in <span className="font-medium">Settings, Add-ons</span>, then
        choose which this boat offers here.
      </p>
    );
  }

  const findAssignment = (addOnId: string) => value.find((v) => v.addOnId === addOnId);

  const toggleOffer = (addOn: AddOnListItem, offered: boolean) => {
    if (offered) {
      onChange([
        ...value,
        {
          addOnId: addOn.id,
          priceCents: null,
          costCents: null,
          isComplimentary: false,
          isActive: true,
        },
      ]);
    } else {
      onChange(value.filter((v) => v.addOnId !== addOn.id));
    }
  };

  const patch = (addOnId: string, updates: Partial<BoatAddOnAssignmentInput>) =>
    onChange(value.map((v) => (v.addOnId === addOnId ? { ...v, ...updates } : v)));

  return (
    <div className="flex flex-col">
      {availableAddOns.map((addOn) => {
        const assignment = findAssignment(addOn.id);
        const offered = !!assignment;
        const complimentary = assignment?.isComplimentary ?? false;
        const priceDollars =
          assignment?.priceCents != null ? String(centsToDollars(assignment.priceCents)) : "";
        const defaultLabel =
          addOn.defaultPriceCents != null
            ? `Default ${centsToDollars(addOn.defaultPriceCents)}`
            : "Set price";
        const costDollars =
          assignment?.costCents != null ? String(centsToDollars(assignment.costCents)) : "";
        const defaultCostLabel =
          addOn.defaultCostCents != null
            ? `Default ${centsToDollars(addOn.defaultCostCents)}`
            : "Cost to KOS";

        return (
          <div
            key={addOn.id}
            className="flex items-start gap-3 border-t border-glass-border py-3 first:border-t-0 first:pt-1"
          >
            <Checkbox
              id={`offer-${addOn.id}`}
              checked={offered}
              onCheckedChange={(c) => toggleOffer(addOn, !!c)}
              className="mt-0.5"
            />
            <div className="min-w-0 flex-1">
              <label
                htmlFor={`offer-${addOn.id}`}
                className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1"
              >
                <span className="text-sm font-medium text-foreground">{addOn.name}</span>
                <span className="rounded-full bg-glass-inset px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  {addOnCategoryLabel(addOn.category)}
                </span>
              </label>
              {addOn.description ? (
                <p className="truncate text-xs text-muted-foreground">{addOn.description}</p>
              ) : null}

              {offered ? (
                <div
                  className={
                    costs ? "mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2" : "mt-3 grid gap-3"
                  }
                >
                  <RowField label="Guest price">
                    <MoneyInput
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`${addOn.name}: guest price`}
                      disabled={complimentary || !prices}
                      value={complimentary ? "" : priceDollars}
                      placeholder={complimentary ? "Included" : defaultLabel}
                      onChange={({ target: { value: text } }) =>
                        patch(addOn.id, {
                          priceCents: text === "" ? null : dollarsToCents(Number(text)),
                        })
                      }
                    />
                  </RowField>
                  {costs ? (
                    <RowField label="Cost to KOS">
                      <MoneyInput
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`${addOn.name}: cost to KOS`}
                        value={costDollars}
                        placeholder={defaultCostLabel}
                        onChange={({ target: { value: text } }) =>
                          patch(addOn.id, {
                            costCents: text === "" ? null : dollarsToCents(Number(text)),
                          })
                        }
                      />
                    </RowField>
                  ) : null}
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground sm:col-span-2">
                    <Switch
                      checked={complimentary}
                      disabled={!prices}
                      onCheckedChange={(v) =>
                        patch(addOn.id, { isComplimentary: v, ...(v ? { priceCents: null } : {}) })
                      }
                    />
                    Included at no charge
                  </label>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
