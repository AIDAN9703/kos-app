"use client";

import { Plus, Trash2 } from "lucide-react";
import { BoatSelect } from "@/features/boats/components/BoatSelect";
import { Button } from "@/shared/components/ui/button";
import { DateTimePicker } from "@/shared/components/ui/date-time-picker";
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
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import { centsToInput, DollarField, FormSection } from "../trip-page/fields";
import { FALLBACK_TIMEZONE, nextKey, type AddOnDraft, type BoatDraft } from "./composer-state";

const ONE_OFF = "one-off";

/** "4 hr" or "2 hr 30 min" between two ISO times; null when either is missing or backwards. */
function lengthText(startsAt: string, endsAt: string): string | null {
  const ms = new Date(endsAt).getTime() - new Date(startsAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  const m = Math.round((ms % 3_600_000) / 60_000);
  if (h >= 24 && m === 0 && h % 24 === 0) return `${h / 24} day${h === 24 ? "" : "s"}`;
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
}

/**
 * One boat of the trip: the boat, when (in the boat's own time zone), guests
 * and pickup; its price from the rate for the length or by hand, cleaning,
 * owner pay (admins), and its add-ons. The live price comes from the
 * preview: what the save would write.
 */
export function ComposerBoat({
  boat,
  index,
  count,
  preview,
  catalog,
  viewer,
  onChange,
  onRemove,
}: {
  boat: BoatDraft;
  index: number;
  count: number;
  /** The preview of this boat, when it could be priced. */
  preview: PricePreview["boats"][number] | null;
  catalog: ComposerVM["addOns"];
  viewer: ComposerVM["viewer"];
  onChange: (patch: Partial<BoatDraft>) => void;
  onRemove: () => void;
}) {
  const tz = preview?.timezone ?? boat.boat?.timezone ?? FALLBACK_TIMEZONE;
  const length = boat.startsAt && boat.endsAt ? lengthText(boat.startsAt, boat.endsAt) : null;
  const rate = preview?.rate ?? null;
  const setAddOn = (key: string, patch: Partial<AddOnDraft>) =>
    onChange({ addOns: boat.addOns.map((a) => (a.key === key ? { ...a, ...patch } : a)) });
  const showOwnerPay = viewer.canSetOwnerPay && !(preview?.ownerIsHouse ?? false);

  return (
    <div className={count > 1 ? "space-y-5 rounded-2xl bg-glass-inset p-4" : "space-y-5"}>
      {count > 1 ? (
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">
            Boat {index + 1}
            {boat.boat?.name ? (
              <span className="ml-2 font-normal text-muted-foreground">{boat.boat.name}</span>
            ) : null}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 text-muted-foreground hover:text-destructive"
            onClick={onRemove}
          >
            <Trash2 className="size-3.5" />
            Remove
          </Button>
        </div>
      ) : null}

      <FormSection title={count > 1 ? undefined : "Boat and time"}>
        <div className="space-y-1.5">
          <Label>Boat</Label>
          <BoatSelect
            value={boat.boatId}
            selectedBoat={boat.boat}
            onChange={(boatId, next) => onChange({ boatId, boat: next })}
            placeholder="Pick a boat"
            showClearButton={false}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>
              Start <span className="font-normal text-muted-foreground">boat&apos;s local time</span>
            </Label>
            <DateTimePicker
              value={boat.startsAt}
              onChange={(startsAt) => {
                // Keep the length when the start moves.
                const was = boat.startsAt && boat.endsAt
                  ? new Date(boat.endsAt).getTime() - new Date(boat.startsAt).getTime()
                  : 4 * 3_600_000;
                const endsAt = new Date(new Date(startsAt).getTime() + Math.max(was, 3_600_000)).toISOString();
                onChange({ startsAt, endsAt });
              }}
              timeZone={tz}
              placeholder="Pick the start"
            />
          </div>
          <div className="space-y-1.5">
            <Label>
              End {length ? <span className="font-normal text-muted-foreground">{length}</span> : null}
            </Label>
            <DateTimePicker
              value={boat.endsAt}
              onChange={(endsAt) => onChange({ endsAt })}
              timeZone={tz}
              placeholder="Pick the end"
            />
          </div>
          <div className="space-y-1.5">
            <Label>
              Guests{" "}
              {preview ? (
                <span className="font-normal text-muted-foreground">up to {preview.capacity}</span>
              ) : null}
            </Label>
            <Input
              type="number"
              min={1}
              value={boat.guests}
              onChange={(e) => onChange({ guests: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Pickup</Label>
            <Input
              value={boat.pickup}
              onChange={(e) => onChange({ pickup: e.target.value })}
              placeholder="Marina or dock"
            />
          </div>
        </div>
      </FormSection>

      <FormSection title="Price">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Charter from</Label>
            <Select
              value={boat.priceMode}
              onValueChange={(v) =>
                onChange(
                  v === "hand" && rate && boat.charter.trim() === ""
                    ? { priceMode: "hand", charter: centsToInput(rate.unitCents * rate.quantity) }
                    : { priceMode: v as BoatDraft["priceMode"] }
                )
              }
            >
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rate">
                  {rate
                    ? `The rate · ${rate.label} · ${formatCents(rate.unitCents * rate.quantity)}`
                    : "The boat's rate"}
                </SelectItem>
                <SelectItem value="hand">A price I enter</SelectItem>
              </SelectContent>
            </Select>
            {boat.priceMode === "rate" && preview && !rate ? (
              <p className="text-xs text-warning">No rate fits a trip this long: enter a price.</p>
            ) : null}
          </div>
          {boat.priceMode === "hand" ? (
            <DollarField
              label="Charter price"
              value={boat.charter}
              onChange={(charter) => onChange({ charter })}
            />
          ) : (
            <div className="hidden sm:block" />
          )}
          <DollarField
            label="Cleaning"
            value={boat.cleaning}
            onChange={(cleaning) => onChange({ cleaning })}
            placeholder={
              preview?.cleaningCents != null && boat.cleaning.trim() === ""
                ? `Boat's fee, ${formatCents(preview.cleaningCents)}`
                : "Boat's fee"
            }
            hint="Type 0 for none."
          />
          {showOwnerPay ? (
            <DollarField
              label="Owner pay"
              value={boat.ownerPay}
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
      </FormSection>

      <FormSection
        title="Add-ons"
        aside={
          <Select
            value=""
            onValueChange={(v) => {
              const item = catalog.find((c) => c.id === v);
              onChange({
                addOns: [
                  ...boat.addOns,
                  {
                    key: nextKey("addon"),
                    addOnId: item?.id ?? null,
                    label: item?.name ?? "",
                    quantity: "1",
                    unit: "",
                  },
                ],
              });
            }}
          >
            <SelectTrigger
              className="h-8 w-auto gap-1.5 rounded-full border-0 bg-glass-strong px-3 text-xs font-medium"
              aria-label="Add an add-on"
            >
              <Plus className="size-3.5" />
              <span>Add-on</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ONE_OFF}>A one-off</SelectItem>
              {catalog.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                  {c.defaultPriceCents !== null ? ` · ${formatCents(c.defaultPriceCents)}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      >
        {boat.addOns.length === 0 ? (
          <p className="text-sm text-muted-foreground">None.</p>
        ) : (
          <div className="space-y-2">
            {boat.addOns.map((a) => (
              <div key={a.key} className="grid grid-cols-[1fr_5rem_9rem_auto] items-center gap-2">
                <Input
                  value={a.label}
                  onChange={(e) => setAddOn(a.key, { label: e.target.value })}
                  placeholder="Name"
                  className="h-9"
                />
                <Input
                  type="number"
                  min={1}
                  value={a.quantity}
                  onChange={(e) => setAddOn(a.key, { quantity: e.target.value })}
                  className="h-9"
                  aria-label="Quantity"
                />
                <DollarField
                  value={a.unit}
                  onChange={(unit) => setAddOn(a.key, { unit })}
                  placeholder={a.addOnId ? "Boat's price" : "0.00"}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9 text-muted-foreground hover:text-destructive"
                  aria-label={`Remove ${a.label || "add-on"}`}
                  onClick={() => onChange({ addOns: boat.addOns.filter((x) => x.key !== a.key) })}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </FormSection>
    </div>
  );
}
