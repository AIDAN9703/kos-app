"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import type { AddOnListItem } from "@/features/add-ons/add-on.types";
import type { CatalogMake } from "@/features/boat-catalog/boat-catalog.types";
import { MakePicker, ModelPicker } from "@/features/boat-catalog/components/CatalogPicker";
import { updateBoat } from "@/features/boats/boat.actions";
import { categoryLabel } from "@/features/boats/boat-presentation";
import type { BoatAddOnAssignmentInput } from "@/features/boats/boat.validation";
import { boatCategoryEnum } from "@/database/schema/enums";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { CustomPlacesAutocomplete } from "@/shared/components/ui/custom-places-autocomplete";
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
export interface BoatListingValues {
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
  crewRequired: boolean;
  crewIncluded: boolean;
  dayCharter: boolean;
  termCharter: boolean;
  fuelIncluded: boolean;
}

const CHIPS_SHOWN = 5;

/** A whole number typed in a row, or null when it's left empty; NaN for the door to refuse. */
const wholeOrNull = (text: string): number | null => (text.trim() === "" ? null : Number(text));
const textOrNull = (text: string): string | null => text.trim() || null;
const join = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");

const CHARTER: {
  key: "crewRequired" | "crewIncluded" | "dayCharter" | "termCharter" | "fuelIncluded";
  label: string;
}[] = [
  { key: "crewIncluded", label: "Crew included" },
  { key: "crewRequired", label: "Needs a crew" },
  { key: "fuelIncluded", label: "Fuel included" },
  { key: "dayCharter", label: "Day trips" },
  { key: "termCharter", label: "Term charters" },
];

/**
 * Listing (PORTALS 9.8): the photo strip, then what the boat is and how
 * guests see it, each row saved on its own (updateBoat takes just the row's
 * fields). All photos opens them to add, reorder (the first is the cover)
 * and remove.
 */
/** Saves one row's fields: staff's updateBoat by default, the owner portal's own door on /owner. */
export type ListingSave = (
  boatId: string,
  patch: Record<string, unknown>
) => Promise<ActionResponse<unknown>>;

export function BoatListingPanel({
  boatId,
  values: v,
  catalog,
  availableAddOns,
  saveListing = updateBoat,
  forOwner = false,
  className,
}: {
  boatId: string;
  values: BoatListingValues;
  catalog: CatalogMake[];
  availableAddOns: AddOnListItem[];
  saveListing?: ListingSave;
  /**
   * The owner's Listing tab (PORTALS 4.2): photos, type, size, features,
   * safety and description. The name, model, where it leaves from, what's
   * included, add-ons, the home page and staff notes stay with staff.
   */
  forOwner?: boolean;
  className?: string;
}) {
  const [photosOpen, setPhotosOpen] = useState(false);
  const save = (patch: Record<string, unknown>) => saveListing(boatId, patch);
  const staff = !forOwner;
  const shown = v.photos.slice(0, 4);
  const more = v.photos.length - shown.length;

  return (
    <GlassPanel
      title="Listing"
      aside={
        <Button
          type="button"
          variant="glass"
          size="sm"
          className="h-8 rounded-full border-0 px-3.5"
          onClick={() => setPhotosOpen(true)}
        >
          {v.photos.length === 0 ? "Add photos" : `All ${v.photos.length} photos`}
        </Button>
      }
      className={className}
    >
      {shown.length > 0 ? (
        <div className="grid grid-cols-4 gap-2">
          {shown.map((url, i) => (
            <button
              key={url}
              type="button"
              onClick={() => setPhotosOpen(true)}
              aria-label={i === 0 ? "Cover photo: open all photos" : "Open all photos"}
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
        <EditRow
          label="Type"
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
        {staff ? (
          <EditRow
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
        <EditRow
          label="Size"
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
              <RowField label="Length, ft">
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
        <EditRow
          label="Features"
          stacked
          value={<Chips items={v.features} empty="None yet" />}
          initial={v.features}
          onSave={(features) => save({ features })}
          edit={(d, set) => <ListEditor items={d} onChange={set} placeholder="Swim platform" />}
        />
        <EditRow
          label="Safety equipment"
          stacked
          value={<Chips items={v.safetyEquipment} empty="None listed" />}
          initial={v.safetyEquipment}
          onSave={(safetyEquipment) => save({ safetyEquipment })}
          edit={(d, set) => <ListEditor items={d} onChange={set} placeholder="Life jackets" />}
        />
        <EditRow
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
        {staff ? <LocationRow v={v} onSave={save} /> : null}
        {staff ? (
          <EditRow
            label="Includes"
            stacked
            value={join(CHARTER.filter((c) => v[c.key]).map((c) => c.label)) || "Nothing yet"}
            initial={
              Object.fromEntries(CHARTER.map((c) => [c.key, v[c.key]])) as Record<
                (typeof CHARTER)[number]["key"],
                boolean
              >
            }
            onSave={(d) => save(d)}
            edit={(d, set) => (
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
            )}
          />
        ) : null}
        {staff ? (
          <EditRow
            label="Add-ons offered"
            stacked
            value={<Chips items={v.addOnNames} empty="None" />}
            initial={v.addOns}
            onSave={(boatAddOns) => save({ boatAddOns })}
            edit={(d, set) => (
              <BoatAddOns value={d} onChange={set} availableAddOns={availableAddOns} />
            )}
          />
        ) : null}
        {staff ? (
          <EditRow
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

      <PhotosDialog
        boatId={boatId}
        boatName={v.name}
        photos={v.photos}
        save={save}
        open={photosOpen}
        onOpenChange={setPhotosOpen}
      />
    </GlassPanel>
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

/** A list of short items: type one and press Enter (or Add); x takes one out. */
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
        <span className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 rounded-full bg-glass-strong py-1 pl-2.5 pr-1 text-xs font-medium text-foreground"
            >
              {item}
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(items.filter((i) => i !== item))}
                className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-glass-inset hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </span>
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
}: {
  v: BoatListingValues;
  onSave: (patch: Record<string, unknown>) => Promise<ActionResponse<unknown>>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <EditRow
      label="Leaves from"
      value={v.locationLabel ?? <span className="text-warning">Not set</span>}
      aside={
        v.locationCoordinates ? null : (
          <span className="text-xs font-normal text-warning">No map point</span>
        )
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
            <CustomPlacesAutocomplete
              onPlaceSelected={(place) => {
                set({
                  label: d.label || place.formatted_address,
                  point: { lat: place.coordinates.lat, lng: place.coordinates.lng },
                });
                setOpen(false);
              }}
              placeholder="Search for the marina"
              defaultValue=""
              types={["establishment", "geocode"]}
              isOpen={open}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              className="w-full"
              // The suggestions list is placed against this box, so it opens under the input.
              containerClassName="relative w-full"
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
      <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl">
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
          <p className="py-6 text-center text-sm text-muted-foreground">No photos yet.</p>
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
            className="border-0"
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
