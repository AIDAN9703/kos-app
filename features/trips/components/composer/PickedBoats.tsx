"use client";

import { useId, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { ApprovalChip, BoatThumb } from "@/features/availability/components/FreeBoats";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { Button } from "@/shared/components/ui/button";
import { Field, FieldGroup } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { formatCents } from "@/shared/money/cents";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import { centsToInput, DollarField } from "../trip-page/fields";
import type { BoatDraft } from "./composer-state";

const PRICE_MODES: { value: BoatDraft["priceMode"]; label: string }[] = [
  { value: "rate", label: "The boat's rate" },
  { value: "hand", label: "A price I enter" },
];

/**
 * The boats on the trip, under Free boats: rows with each one's approval
 * chip and Remove, and behind "Price and pickup" what's rarely changed: the
 * pickup, the charter (the rate, or a price typed by hand), cleaning, owner
 * pay (admins) and, with more than one boat, its guests.
 */
export function PickedBoats({
  boats,
  previews,
  viewer,
  onChange,
  onRemove,
}: {
  boats: BoatDraft[];
  /** Each boat's live price, by its key, when it could be priced. */
  previews: Record<string, PricePreview["boats"][number] | undefined>;
  viewer: ComposerVM["viewer"];
  onChange: (key: string, patch: Partial<BoatDraft>) => void;
  onRemove: (key: string) => void;
}) {
  if (boats.length === 0) return null;
  return (
    <FieldGroup title="On this trip" className="gap-0">
      <ul aria-label="On this trip" className="mt-1 flex flex-col">
        {boats.map((b) => (
          <PickedBoat
            key={b.key}
            draft={b}
            many={boats.length > 1}
            preview={previews[b.key]}
            viewer={viewer}
            onChange={(patch) => onChange(b.key, patch)}
            onRemove={() => onRemove(b.key)}
          />
        ))}
      </ul>
    </FieldGroup>
  );
}

function PickedBoat({
  draft,
  many,
  preview,
  viewer,
  onChange,
  onRemove,
}: {
  draft: BoatDraft;
  many: boolean;
  preview: PricePreview["boats"][number] | undefined;
  viewer: ComposerVM["viewer"];
  onChange: (patch: Partial<BoatDraft>) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rate = preview?.rate ?? null;
  const showOwnerPay =
    viewer.canSetOwnerPay && !(preview?.ownerIsHouse ?? draft.boat.ownerIsHouse ?? false);
  const b = draft.boat;
  return (
    <li className="border-b border-glass-border py-3 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-3">
        <BoatThumb image={b.image} sizes="44px" className="size-11 rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{b.name}</span>
          <span className="block truncate text-[13px] text-muted-foreground">
            {[b.model, `${b.capacity} seats`].filter(Boolean).join(" · ")}
          </span>
        </span>
        {b.approval ? <ApprovalChip approval={b.approval} /> : null}
        <span className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            Price and pickup
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </Button>
          <Button
            type="button"
            variant="glass"
            size="icon-round"
            aria-label={`Take ${b.name} off the trip`}
            onClick={onRemove}
          >
            <X />
          </Button>
        </span>
      </div>
      {open ? (
        <div className="mt-4 grid grid-cols-1 gap-4 pb-1 sm:grid-cols-2">
          <Field
            label="Charter from"
            className="sm:col-span-2"
            hint={
              draft.priceMode === "rate" && preview && !rate ? (
                <span className="text-warning">
                  {viewer.canDiscount
                    ? "No rate fits a trip this long: enter a price."
                    : "No rate fits a trip this long: only the KOS team can price it."}
                </span>
              ) : rate ? (
                `The rate: ${rate.label} · ${formatCents(rate.unitCents * rate.quantity)}`
              ) : undefined
            }
          >
            <SegmentedPills
              label="Charter from"
              options={PRICE_MODES}
              value={draft.priceMode}
              onChange={(mode) =>
                onChange(
                  mode === "hand" && rate && draft.charter.trim() === ""
                    ? { priceMode: "hand", charter: centsToInput(rate.unitCents * rate.quantity) }
                    : { priceMode: mode }
                )
              }
              className="self-start"
            />
          </Field>
          <Field label="Pickup" htmlFor={`${id}-pickup`}>
            <Input
              id={`${id}-pickup`}
              value={draft.pickup}
              onChange={(e) => onChange({ pickup: e.target.value })}
              placeholder="Marina or dock"
            />
          </Field>
          {many ? (
            <Field
              label={`Guests on ${b.name}`}
              htmlFor={`${id}-guests`}
              hint="Empty: the trip's group."
            >
              <Input
                id={`${id}-guests`}
                inputMode="numeric"
                value={draft.guests}
                onChange={(e) =>
                  onChange({ guests: e.target.value.replace(/\D/g, "").slice(0, 4) })
                }
              />
            </Field>
          ) : null}
          {draft.priceMode === "hand" ? (
            <DollarField
              id={`${id}-charter`}
              label="Charter price"
              value={draft.charter}
              onChange={(charter) => onChange({ charter })}
            />
          ) : null}
          <DollarField
            id={`${id}-cleaning`}
            label="Cleaning"
            value={draft.cleaning}
            onChange={(cleaning) => onChange({ cleaning })}
            placeholder={
              preview?.cleaningCents != null && draft.cleaning.trim() === ""
                ? `Boat's fee, ${formatCents(preview.cleaningCents)}`
                : "Boat's fee"
            }
            // A broker can't go under the boat's fee (rule 13).
            hint={viewer.canDiscount ? "Type 0 for none." : undefined}
          />
          {showOwnerPay ? (
            <DollarField
              id={`${id}-owner-pay`}
              label="Owner pay"
              value={draft.ownerPay}
              onChange={(ownerPay) => onChange({ ownerPay })}
              placeholder={
                preview?.rateOwnerPayCents != null
                  ? `From the rate, ${formatCents(preview.rateOwnerPayCents)}`
                  : "From the rate's net"
              }
              hint={
                preview && preview.rateOwnerPayCents === null
                  ? "The rate has no owner net: set it."
                  : undefined
              }
            />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
