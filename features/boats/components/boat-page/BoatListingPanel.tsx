"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import type { AddOnListItem } from "@/features/add-ons/add-on.types";
import type { CatalogMake } from "@/features/boat-catalog/boat-catalog.types";
import { MakePicker, ModelPicker } from "@/features/boat-catalog/components/CatalogPicker";
import { updateBoat } from "@/features/boats/boat.actions";
import { categoryLabel, wholeOrNull } from "@/features/boats/boat-presentation";
import type { BoatAddOnAssignmentInput } from "@/features/boats/boat.validation";
import { boatCategoryEnum } from "@/database/schema/enums";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { PlacesAutocomplete } from "@/shared/components/ui/places-autocomplete";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { ImageUpload } from "@/shared/components/ui/image-upload";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { BoatAddOns } from "./BoatAddOns";
import { BoatPhoto } from "./BoatPhoto";
import { EditRow, RowField, saveError } from "@/shared/components/EditRow";
import { PhotoGrid } from "./PhotoGrid";

/** The listing as the boat page edits it (the listing details of updateBoatSchema). */
interface BoatListingValues {
  name: string;
  displayTitle: string | null;
  description: string | null;
  category: (typeof boatCategoryEnum.enumValues)[number];
  featured: boolean;
  featuredOrder: number | null;
  ownerNotes: string | null;
  make: string | null;
  model: string | null;
  yearBuilt: number | null;
  lengthFt: number;
  sleeps: number | null;
  bathrooms: number | null;
  features: string[];
  safetyEquipment: string[];
  photos: string[];
  addOns: BoatAddOnAssignmentInput[];
  /** The offered add-ons' names, for the row. */
  addOnNames: string[];
  locationLabel: string | null;
  locationCoordinates: { lat: number; lng: number } | null;
  /** What doesn't add up between the label, the map point and the region (placeWarning). */
  locationWarning?: string | null;
  /** The next two are staff's rows: the owner's Listing tab leaves them out. */
  dockInfo?: string | null;
  parkingInfo?: string | null;
  dayCharter: boolean;
  termCharter: boolean;
  fuelIncluded: boolean;
}

/** Add-ons are short names, shown as chips; features and safety run to sentences, shown as a list. */
const CHIPS_SHOWN = 5;
const ITEMS_SHOWN = 4;

const textOrNull = (text: string): string | null => text.trim() || null;
const join = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");

/**
 * Every charter includes the guest's selection of captain and crew, so Includes always says so.
 * The words are the public site's: never "captain and crew included" (Coast Guard wording, Aidan 2026-12-30).
 */
const CREW_INCLUDED = "Captain and crew selection included";

const CHARTER: {
  key: "dayCharter" | "termCharter" | "fuelIncluded";
  label: string;
}[] = [
  { key: "fuelIncluded", label: "Fuel included" },
  { key: "dayCharter", label: "Day trips" },
  { key: "termCharter", label: "Term charters" },
];

/** Saves one row's fields: staff's updateBoat by default, the owner portal's own door on /owner. */
type ListingSave = (
  boatId: string,
  patch: Record<string, unknown>
) => Promise<ActionResponse<unknown>>;

/**
 * Listing (PORTALS 9.8): the photo strip, then what the boat is and how
 * guests see it, each row saved on its own (updateBoat takes just the row's
 * fields). All photos opens them to add, reorder (the first is the cover)
 * and remove. `readOnly` (an admin's "Open as owner") shows it all without
 * pencils, and the photos don't open. `addOnCosts` shows each add-on's cost
 * to KOS and lets its guest price change (boat:edit-rates, by someone who
 * sees costs); without it the price shows but stays as it is.
 */
export function BoatListingPanel({
  boatId,
  values: v,
  catalog,
  availableAddOns,
  addOnCosts = true,
  saveListing = updateBoat,
  forOwner = false,
  readOnly = false,
}: {
  boatId: string;
  values: BoatListingValues;
  catalog: CatalogMake[];
  availableAddOns: AddOnListItem[];
  /**
   * Show and change add-ons' costs to KOS, and change their guest prices; off, the save
   * keeps the boat's (updateBoat).
   */
  addOnCosts?: boolean;
  saveListing?: ListingSave;
  /**
   * The owner's Listing tab (PORTALS 4.2): photos, type, size, features,
   * safety and description. The name, model, where it leaves from, boarding,
   * parking, what's included, add-ons, the home page and staff notes stay
   * with staff.
   */
  forOwner?: boolean;
  /** An admin's "Open as owner": the listing as it is, with no pencils and no photo editing. */
  readOnly?: boolean;
}) {
  const [photosOpen, setPhotosOpen] = useState(false);
  const save = (patch: Record<string, unknown>) => saveListing(boatId, patch);
  const staff = !forOwner;
  const shown = v.photos.slice(0, 4);
  const more = v.photos.length - shown.length;

  const typeRow = (stacked: boolean) => (
    <EditRow
      readOnly={readOnly}
      label="Type"
      stacked={stacked}
      value={categoryLabel(v.category)}
      initial={v.category}
      onSave={(category) => save({ category })}
      edit={(d, set) => (
        <Select value={d} onValueChange={(next) => set(next as BoatListingValues["category"])}>
          <SelectTrigger aria-label="Type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {boatCategoryEnum.enumValues.map((c) => (
              <SelectItem key={c} value={c}>
                {categoryLabel(c)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    />
  );
  const sizeRow = (stacked: boolean) => (
    <EditRow
      readOnly={readOnly}
      label="Size"
      stacked={stacked}
      value={join([
        `${v.lengthFt} ft`,
        v.sleeps ? `sleeps ${v.sleeps}` : null,
        v.bathrooms ? `${v.bathrooms} head${v.bathrooms === 1 ? "" : "s"}` : null,
      ])}
      initial={{
        length: String(v.lengthFt),
        sleeps: v.sleeps ? String(v.sleeps) : "",
        bathrooms: v.bathrooms ? String(v.bathrooms) : "",
      }}
      onSave={(d) =>
        save({
          lengthFt: Number(d.length),
          sleeps: wholeOrNull(d.sleeps),
          bathrooms: wholeOrNull(d.bathrooms),
        })
      }
      edit={(d, set) => (
        <div className="grid grid-cols-3 gap-3">
          <RowField label="Length in feet">
            <Input
              inputMode="numeric"
              value={d.length}
              onChange={(e) => set({ ...d, length: e.target.value })}
            />
          </RowField>
          <RowField label="Sleeps">
            <Input
              inputMode="numeric"
              value={d.sleeps}
              onChange={(e) => set({ ...d, sleeps: e.target.value })}
            />
          </RowField>
          <RowField label="Heads">
            <Input
              inputMode="numeric"
              value={d.bathrooms}
              onChange={(e) => set({ ...d, bathrooms: e.target.value })}
            />
          </RowField>
        </div>
      )}
    />
  );

  return (
    <GlassPanel
      title="Listing"
      aside={
        readOnly ? (
          <span className="text-[13px] text-muted-foreground">Read-only</span>
        ) : (
          <button
            type="button"
            onClick={() => setPhotosOpen(true)}
            className="text-[13px] text-muted-foreground transition-colors hover:text-foreground"
          >
            {v.photos.length === 0 ? "Add photos" : `All ${v.photos.length} photos`}
          </button>
        )
      }
    >
      {shown.length > 0 ? (
        <div className="grid grid-cols-4 gap-2">
          {shown.map((url, i) => (
            <button
              key={url}
              type="button"
              // Read-only, the photos only show: there's nothing to open them for.
              disabled={readOnly}
              onClick={() => setPhotosOpen(true)}
              aria-label={
                readOnly
                  ? i === 0
                    ? "Cover photo"
                    : "Photo"
                  : i === 0
                    ? "Cover photo: open all photos"
                    : "Open all photos"
              }
              className="relative aspect-[4/3] overflow-hidden rounded-xl ring-1 ring-inset ring-glass-border"
            >
              <BoatPhoto
                url={url}
                context="thumb"
                sizes="120px"
                className="absolute inset-0 size-full"
              />
              {i === 0 ? (
                <span className="absolute bottom-1.5 left-1.5 rounded-full bg-dark-bg/70 px-2 py-0.5 text-xs font-semibold text-white">
                  Cover
                </span>
              ) : null}
              {i === shown.length - 1 && more > 0 ? (
                <span className="absolute inset-0 grid place-items-center bg-dark-bg/60 text-sm font-semibold text-white">
                  +{more}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col">
        {staff ? (
          <EditRow
            readOnly={readOnly}
            label="Name"
            value={
              // "(shown as …)" only when guests see a different name.
              v.displayTitle && v.displayTitle.trim() !== v.name.trim()
                ? `${v.name} (shown as ${v.displayTitle})`
                : v.name
            }
            initial={{ name: v.name, displayTitle: v.displayTitle ?? "" }}
            onSave={(d) => save({ name: d.name.trim(), displayTitle: textOrNull(d.displayTitle) })}
            edit={(d, set) => (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <RowField label="Name">
                  <Input value={d.name} onChange={(e) => set({ ...d, name: e.target.value })} />
                </RowField>
                <RowField label="Shown to guests as (optional)">
                  <Input
                    value={d.displayTitle}
                    onChange={(e) => set({ ...d, displayTitle: e.target.value })}
                  />
                </RowField>
              </div>
            )}
          />
        ) : null}
        {/* The owner's page is one wide column: Type and Size sit side by side as stacked rows,
            so each value stays under its label instead of across the page. */}
        {staff ? typeRow(false) : null}
        {staff ? (
          <EditRow
            readOnly={readOnly}
            label="Model"
            value={
              join([
                [v.make, v.model].filter(Boolean).join(" "),
                v.yearBuilt ? String(v.yearBuilt) : null,
              ]) || "Not set"
            }
            initial={{
              make: v.make ?? "",
              model: v.model ?? "",
              year: v.yearBuilt ? String(v.yearBuilt) : "",
            }}
            onSave={(d) =>
              save({
                make: textOrNull(d.make),
                model: textOrNull(d.model),
                yearBuilt: wholeOrNull(d.year),
              })
            }
            edit={(d, set) => (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <RowField label="Make">
                  <MakePicker
                    mode="add"
                    catalog={catalog}
                    value={d.make}
                    onChange={(make) => set({ ...d, make, model: make === d.make ? d.model : "" })}
                  />
                </RowField>
                <RowField label="Model">
                  <ModelPicker
                    mode="add"
                    catalog={catalog}
                    make={d.make}
                    value={d.model}
                    onChange={(model) => set({ ...d, model })}
                  />
                </RowField>
                <RowField label="Year">
                  <Input
                    inputMode="numeric"
                    value={d.year}
                    placeholder="2019"
                    onChange={(e) => set({ ...d, year: e.target.value })}
                    className="tabular-nums"
                  />
                </RowField>
              </div>
            )}
          />
        ) : null}
        {staff ? (
          sizeRow(false)
        ) : (
          <div className="grid border-b border-glass-border sm:grid-cols-2 sm:gap-x-10 [&>*]:border-b-0 max-sm:[&>*:first-child]:border-b">
            {typeRow(true)}
            {sizeRow(true)}
          </div>
        )}
        <EditRow
          readOnly={readOnly}
          label="Features"
          stacked
          value={<Items items={v.features} empty="None yet" />}
          initial={v.features}
          onSave={(features) => save({ features })}
          edit={(d, set) => <ListEditor items={d} onChange={set} placeholder="Swim platform" />}
        />
        <EditRow
          readOnly={readOnly}
          label="Safety equipment"
          stacked
          value={<Items items={v.safetyEquipment} empty="None listed" />}
          initial={v.safetyEquipment}
          onSave={(safetyEquipment) => save({ safetyEquipment })}
          edit={(d, set) => <ListEditor items={d} onChange={set} placeholder="Life jackets" />}
        />
        <EditRow
          readOnly={readOnly}
          label="Description"
          stacked
          value={
            v.description ? (
              <p className="line-clamp-2">{v.description}</p>
            ) : (
              <span className="text-muted-foreground">No description yet</span>
            )
          }
          initial={v.description ?? ""}
          onSave={(text) => save({ description: textOrNull(text) })}
          edit={(d, set) => (
            // A listing's description runs long: more lines than a note's box.
            <Textarea
              aria-label="Description"
              value={d}
              onChange={(e) => set(e.target.value)}
              rows={6}
            />
          )}
        />
        {staff ? <LocationRow v={v} onSave={save} readOnly={readOnly} /> : null}
        {staff ? (
          <GuestDetailRow
            label="Boarding details"
            field="dockInfo"
            value={v.dockInfo}
            placeholder="Slip C-14, gate code, where to meet"
            onSave={save}
            readOnly={readOnly}
          />
        ) : null}
        {staff ? (
          <GuestDetailRow
            label="Parking"
            field="parkingInfo"
            value={v.parkingInfo}
            placeholder="Garage next to the marina, $20 a day"
            onSave={save}
            readOnly={readOnly}
          />
        ) : null}
        {staff ? (
          <EditRow
            readOnly={readOnly}
            label="Includes"
            stacked
            value={join([CREW_INCLUDED, ...CHARTER.filter((c) => v[c.key]).map((c) => c.label)])}
            initial={
              Object.fromEntries(CHARTER.map((c) => [c.key, v[c.key]])) as Record<
                (typeof CHARTER)[number]["key"],
                boolean
              >
            }
            onSave={(d) => save(d)}
            edit={(d, set) => (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">{CREW_INCLUDED}, on every boat.</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CHARTER.map((c) => (
                    <label key={c.key} className="flex items-center gap-2 text-sm text-foreground">
                      <Switch
                        checked={d[c.key]}
                        onCheckedChange={(on) => set({ ...d, [c.key]: on })}
                      />
                      {c.label}
                    </label>
                  ))}
                </div>
              </div>
            )}
          />
        ) : null}
        {staff ? (
          <EditRow
            readOnly={readOnly}
            label="Add-ons offered"
            stacked
            value={<Chips items={v.addOnNames} empty="None" />}
            initial={v.addOns}
            onSave={(boatAddOns) => save({ boatAddOns })}
            edit={(d, set) => (
              <BoatAddOns
                value={d}
                onChange={set}
                availableAddOns={availableAddOns}
                costs={addOnCosts}
                prices={addOnCosts}
              />
            )}
          />
        ) : null}
        {staff ? (
          <EditRow
            readOnly={readOnly}
            label="Home page"
            value={
              v.featured
                ? `Featured${v.featuredOrder ? `, #${v.featuredOrder}` : ""}`
                : "Not featured"
            }
            initial={{
              featured: v.featured,
              order: v.featuredOrder ? String(v.featuredOrder) : "",
            }}
            onSave={(d) =>
              save({
                featured: d.featured,
                featuredOrder: d.featured ? wholeOrNull(d.order) : null,
              })
            }
            edit={(d, set) => (
              <div className="flex flex-wrap items-end gap-4">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <Switch
                    checked={d.featured}
                    onCheckedChange={(featured) => set({ ...d, featured })}
                  />
                  In the featured fleet
                </label>
                {d.featured ? (
                  <RowField label="Order, 1 first" className="w-28">
                    <Input
                      inputMode="numeric"
                      value={d.order}
                      onChange={(e) => set({ ...d, order: e.target.value })}
                    />
                  </RowField>
                ) : null}
              </div>
            )}
          />
        ) : null}
        {staff ? (
          <EditRow
            readOnly={readOnly}
            label="Notes for staff"
            stacked
            value={
              v.ownerNotes ? (
                <p className="whitespace-pre-line">{v.ownerNotes}</p>
              ) : (
                <span className="text-muted-foreground">None</span>
              )
            }
            initial={v.ownerNotes ?? ""}
            onSave={(text) => save({ ownerNotes: textOrNull(text) })}
            edit={(d, set) => <Textarea value={d} onChange={(e) => set(e.target.value)} />}
          />
        ) : null}
      </div>

      {readOnly ? null : (
        <PhotosDialog
          boatId={boatId}
          boatName={v.name}
          photos={v.photos}
          save={save}
          open={photosOpen}
          onOpenChange={setPhotosOpen}
        />
      )}
    </GlassPanel>
  );
}

/** A short list of sentences, one line each (the whole line on hover), then how many more. */
function Items({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <span className="text-muted-foreground">{empty}</span>;
  const more = items.length - ITEMS_SHOWN;
  return (
    <ul className="flex flex-col gap-1">
      {items.slice(0, ITEMS_SHOWN).map((item) => (
        <li key={item} className="flex min-w-0 gap-2">
          <span aria-hidden className="text-muted-foreground">
            •
          </span>
          <span className="min-w-0 truncate" title={item}>
            {item}
          </span>
        </li>
      ))}
      {more > 0 ? <li className="pl-4 text-muted-foreground">and {more} more</li> : null}
    </ul>
  );
}

function Chips({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <span className="text-muted-foreground">{empty}</span>;
  const more = items.length - CHIPS_SHOWN;
  return (
    <span className="flex flex-wrap gap-1.5">
      {items.slice(0, CHIPS_SHOWN).map((item) => (
        <span
          key={item}
          className="rounded-full bg-glass-strong px-2.5 py-1 text-xs font-medium text-foreground"
        >
          {item}
        </span>
      ))}
      {more > 0 ? (
        <span className="rounded-full bg-glass-inset px-2.5 py-1 text-xs text-muted-foreground">
          +{more}
        </span>
      ) : null}
    </span>
  );
}

/** A list of items: type one and press Enter (or Add); x takes one out. */
function ListEditor({
  items,
  onChange,
  placeholder,
}: {
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
}) {
  const [text, setText] = useState("");
  const add = () => {
    const item = text.trim();
    if (item && !items.includes(item)) onChange([...items, item]);
    setText("");
  };
  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 ? (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li
              key={item}
              className="flex min-h-10 items-center gap-2 border-b border-glass-border py-1 text-sm text-foreground"
            >
              <span className="min-w-0 flex-1">{item}</span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(items.filter((i) => i !== item))}
                className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <Input
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="glass" size="pill" onClick={add}>
          Add
        </Button>
      </div>
    </div>
  );
}

function LocationRow({
  v,
  onSave,
  readOnly,
}: {
  v: BoatListingValues;
  onSave: (patch: Record<string, unknown>) => Promise<ActionResponse<unknown>>;
  readOnly: boolean;
}) {
  return (
    <EditRow
      readOnly={readOnly}
      label="Leaves from"
      value={v.locationLabel ?? <span className="text-warning">Not set</span>}
      aside={
        <>
          {v.locationCoordinates ? null : (
            <span className="text-xs font-normal text-warning">No map point</span>
          )}
          {/* Its own line under the value. */}
          {v.locationWarning ? (
            <span className="basis-full text-xs font-normal text-warning">{v.locationWarning}</span>
          ) : null}
        </>
      }
      initial={{ label: v.locationLabel ?? "", point: v.locationCoordinates }}
      onSave={(d) => onSave({ locationLabel: textOrNull(d.label), locationCoordinates: d.point })}
      edit={(d, set) => (
        <div className="flex flex-col gap-3">
          <RowField label="Marina, as guests see it">
            <Input
              value={d.label}
              onChange={(e) => set({ ...d, label: e.target.value })}
              placeholder="Miami Beach Marina"
            />
          </RowField>
          <RowField label="Map point">
            <PlacesAutocomplete
              // The name comes with the point, so an old one never stays over a new place.
              onPick={(place) => set({ label: place.label, point: place.location })}
              placeholder="Search for the marina"
            />
            <span className="text-xs text-muted-foreground tabular-nums">
              {d.point
                ? `Set: ${d.point.lat.toFixed(5)}, ${d.point.lng.toFixed(5)}`
                : "No map point yet"}
            </span>
          </RowField>
        </div>
      )}
    />
  );
}

/**
 * Boarding details or parking: what a guest needs on the day. It can hold a
 * gate code, so it goes out with the guest's trip and never on the public page.
 */
function GuestDetailRow({
  label,
  field,
  value,
  placeholder,
  onSave,
  readOnly,
}: {
  label: string;
  field: "dockInfo" | "parkingInfo";
  value: string | null | undefined;
  placeholder: string;
  onSave: (patch: Record<string, unknown>) => Promise<ActionResponse<unknown>>;
  readOnly: boolean;
}) {
  const id = `boat-${field}`;
  return (
    <EditRow
      readOnly={readOnly}
      label={label}
      stacked
      value={
        value ? (
          <p className="whitespace-pre-line">{value}</p>
        ) : (
          <span className="text-muted-foreground">Not set</span>
        )
      }
      initial={value ?? ""}
      onSave={(text) => onSave({ [field]: textOrNull(text) })}
      edit={(d, set) => (
        <RowField
          label="Details"
          htmlFor={id}
          hint="Shown with the guest's trip, never on the public boat page."
        >
          <Textarea
            id={id}
            value={d}
            onChange={(e) => set(e.target.value)}
            placeholder={placeholder}
            maxLength={500}
            aria-describedby={`${id}-message`}
          />
        </RowField>
      )}
    />
  );
}

/** All photos: add, drag to reorder (the first is the cover) and remove, then save them together. */
function PhotosDialog({
  boatId,
  boatName,
  photos,
  save: savePatch,
  open,
  onOpenChange,
}: {
  boatId: string;
  boatName: string;
  photos: string[];
  save: (patch: Record<string, unknown>) => Promise<ActionResponse<unknown>>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [images, setImages] = useState(photos);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [openedWith, setOpenedWith] = useState<string[] | null>(null);
  // Each time it opens, start from the saved photos.
  if (open && openedWith !== photos) {
    setOpenedWith(photos);
    setImages(photos);
    setError(null);
  }
  const changed = JSON.stringify(images) !== JSON.stringify(photos);

  function save() {
    start(async () => {
      setError(null);
      const result = await savePatch({
        mainImage: images[0] ?? null,
        galleryImages: images.slice(1),
      });
      if (result.success) {
        toast({ title: "Photos saved" });
        onOpenChange(false);
        router.refresh();
      } else {
        setError(saveError(result));
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) setOpenedWith(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Photos</DialogTitle>
          <DialogDescription>Drag to reorder. The first is the cover.</DialogDescription>
        </DialogHeader>
        {images.length > 0 ? (
          <PhotoGrid
            images={images}
            onReorder={(from, to) =>
              setImages((list) => {
                const next = [...list];
                const [moved] = next.splice(from, 1);
                next.splice(to, 0, moved);
                return next;
              })
            }
            onDelete={(index) => setImages((list) => list.filter((_, i) => i !== index))}
          />
        ) : (
          <EmptyLine>No photos yet.</EmptyLine>
        )}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <ImageUpload
            type="boat"
            entityId={boatId}
            entityName={boatName}
            onUploadComplete={(url) =>
              setImages((list) => (list.includes(url) ? list : [...list, url]))
            }
            buttonText="Add photos"
            variant="glass"
            size="pill"
            multiple
          />
          <div className="flex gap-2">
            <Button
              variant="glass"
              size="pill"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button size="pill" onClick={save} disabled={pending || !changed}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : "Save photos"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
