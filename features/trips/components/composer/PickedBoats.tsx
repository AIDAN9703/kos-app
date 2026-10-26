"use client";

import { useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { ApprovalChip, BoatThumb } from "@/features/availability/components/FreeBoats";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { formatCents } from "@/shared/money/cents";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import { centsToInput, DollarField } from "../trip-page/fields";
import type { BoatDraft } from "./composer-state";

/**
 * The boats on the trip, under Free boats: each with its approval chip and
 * Remove, and behind "Price and pickup" what's rarely changed: the pickup,
 * the charter (the rate, or a price typed by hand), cleaning, owner pay
 * (admins) and, with more than one boat, its guests.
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
    <ul aria-label="On this trip" className="flex flex-col gap-2">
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
  const rate = preview?.rate ?? null;
  const showOwnerPay = viewer.canSetOwnerPay && !(preview?.ownerIsHouse ?? draft.boat.ownerIsHouse ?? false);
  const b = draft.boat;
  return (
    <li className="rounded-2xl bg-glass-inset p-2.5 pr-3">
      <div className="flex flex-wrap items-center gap-3">
        <BoatThumb image={b.image} sizes="40px" className="size-10 rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{b.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {[b.model, `${b.capacity} seats`].filter(Boolean).join(" · ")}
          </span>
        </span>
        {b.approval ? <ApprovalChip approval={b.approval} /> : null}
        <Button
          type="button"
          variant="glass"
          aria-expanded={open}
          className="h-8 gap-1 rounded-full border-0 px-3 text-xs font-semibold"
          onClick={() => setOpen((o) => !o)}
        >
          Price and pickup
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        </Button>
        <Button
          type="button"
          variant="glass"
          size="icon"
          aria-label={`Take ${b.name} off the trip`}
          className="size-8 rounded-full border-0"
          onClick={onRemove}
        >
          <X className="size-4" />
        </Button>
      </div>
      {open ? (
        <div className="mt-3 grid grid-cols-1 gap-4 border-t border-glass-border px-1 pt-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Pickup</Label>
            <Input
              value={draft.pickup}
              onChange={(e) => onChange({ pickup: e.target.value })}
              placeholder="Marina or dock"
              className="h-10 rounded-full"
            />
          </div>
          {many ? (
            <div className="space-y-1.5">
              <Label>Guests on {b.name}</Label>
              <Input
                inputMode="numeric"
                value={draft.guests}
                onChange={(e) => onChange({ guests: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                placeholder="The trip's"
                className="h-10 rounded-full"
              />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label>Charter from</Label>
            <Select
              value={draft.priceMode}
              onValueChange={(v) =>
                onChange(
                  v === "hand" && rate && draft.charter.trim() === ""
                    ? { priceMode: "hand", charter: centsToInput(rate.unitCents * rate.quantity) }
                    : { priceMode: v as BoatDraft["priceMode"] }
                )
              }
            >
              <SelectTrigger className="h-10 rounded-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rate">
                  {rate ? `The rate · ${rate.label} · ${formatCents(rate.unitCents * rate.quantity)}` : "The boat's rate"}
                </SelectItem>
                <SelectItem value="hand">A price I enter</SelectItem>
              </SelectContent>
            </Select>
            {draft.priceMode === "rate" && preview && !rate ? (
              <p className="text-xs text-warning">No rate fits a trip this long: enter a price.</p>
            ) : null}
          </div>
          {draft.priceMode === "hand" ? (
            <DollarField label="Charter price" value={draft.charter} onChange={(charter) => onChange({ charter })} />
          ) : null}
          <DollarField
            label="Cleaning"
            value={draft.cleaning}
            onChange={(cleaning) => onChange({ cleaning })}
            placeholder={
              preview?.cleaningCents != null && draft.cleaning.trim() === ""
                ? `Boat's fee, ${formatCents(preview.cleaningCents)}`
                : "Boat's fee"
            }
            hint="Type 0 for none."
          />
          {showOwnerPay ? (
            <DollarField
              label="Owner pay"
              value={draft.ownerPay}
              onChange={(ownerPay) => onChange({ ownerPay })}
              placeholder={
                preview?.rateOwnerPayCents != null
                  ? `From the rate, ${formatCents(preview.rateOwnerPayCents)}`
                  : "From the rate's net"
              }
              hint={preview && preview.rateOwnerPayCents === null ? "The rate has no owner net: set it." : undefined}
            />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
