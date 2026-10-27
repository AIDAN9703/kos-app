"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { Loader2, Plus } from "lucide-react";
import type { CatalogMake } from "@/features/boat-catalog/boat-catalog.types";
import { MakePicker, ModelPicker } from "@/features/boat-catalog/components/CatalogPicker";
import { createBoat } from "@/features/boats/boat.actions";
import { categoryLabel } from "@/features/boats/boat-presentation";
import { OWNER_APPROVAL_CHOICES } from "@/features/boats/domain/owner-approval";
import { NewOwnerDialog } from "@/features/owner-accounts/components/admin/NewOwnerButton";
import { OwnerAccountPicker } from "@/features/owner-accounts/components/OwnerAccountPicker";
import type { OwnerAccountOption } from "@/features/owner-accounts/owner-accounts.types";
import type { RegionChoice } from "@/features/settings/settings.types";
import { boatCategoryEnum } from "@/database/schema/enums";
import { SegmentedPills } from "@/shared/admin/filters";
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/components/ui/sheet";
import type { OwnerApproval, RegionId } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { boatSearchParams } from "../searchParams";

type Category = (typeof boatCategoryEnum.enumValues)[number];

/** The Boats list's gold button: opens the sheet, keeping the filters. */
export function NewBoatButton() {
  const [, setParams] = useQueryStates(boatSearchParams);
  return (
    <Button
      type="button"
      className="h-9 gap-1.5 rounded-full px-4 font-semibold"
      onClick={() => void setParams({ new: 1 })}
    >
      <Plus className="size-3.5" />
      New boat
    </Button>
  );
}


const EMPTY = {
  name: "",
  make: "",
  model: "",
  category: "YACHT" as Category,
  lengthFt: "",
  capacity: "",
  regionId: null as RegionId | null,
  ownerAccountId: "",
  ownerApproval: null as OwnerApproval | null,
};

/**
 * New boat (PORTALS 9.8, wave 3), the right-hand sheet at /admin/boats?new=1
 * (with the owner filter's owner already picked): only what starts a boat. It's made hidden, and
 * the boat page opens to finish it: rates, photos, rules, then Live.
 * - The owner is required, with New owner in the picker.
 * - Ask before each booking or Pre-approved has no default (7.1). A KOS fleet
 *   boat never asks, so the choice is hidden and it's saved pre-approved.
 */
export function NewBoatSheet({
  catalog,
  owners: initialOwners,
  regions,
}: {
  catalog: CatalogMake[];
  owners: OwnerAccountOption[];
  regions: RegionChoice[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [{ new: open, owner: ownerParam }, setParams] = useQueryStates(boatSearchParams);
  const [owners, setOwners] = useState(initialOwners);
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ownerDialog, setOwnerDialog] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);

  // Each opening starts blank, with the owner from the link when there is one.
  const isOpen = open === 1;
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      const picked = owners.some((o) => o.id === ownerParam) ? (ownerParam ?? "") : "";
      setValues({ ...EMPTY, ownerAccountId: picked });
      setErrors({});
      setError(null);
    }
  }

  const owner = owners.find((o) => o.id === values.ownerAccountId);
  const activeRegions = regions.filter((r) => r.isActive);
  const set = <K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const close = () => void setParams({ new: null });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const result = await createBoat({
      name: values.name,
      make: values.make || null,
      model: values.model || null,
      category: values.category,
      lengthFt: values.lengthFt === "" ? undefined : Number(values.lengthFt),
      capacity: values.capacity === "" ? undefined : Number(values.capacity),
      regionId: values.regionId ?? undefined,
      ownerAccountId: values.ownerAccountId || undefined,
      // KOS fleet never asks; the server saves it pre-approved either way.
      ownerApproval: owner?.isHouse ? "PRE_APPROVED" : (values.ownerApproval ?? undefined),
    });
    setSaving(false);
    if (!result.success || !result.data) {
      setErrors(result.fieldErrors ?? {});
      setError(result.fieldErrors ? null : (result.error ?? "Couldn't add the boat."));
      return;
    }
    toast({ title: `${values.name.trim()} added`, description: "It's hidden until you turn it on." });
    router.push(`/admin/boats/${result.data.id}`);
  }

  const message = (key: string) =>
    errors[key]?.[0] ? <p className="text-xs text-destructive">{errors[key]?.[0]}</p> : null;

  return (
    <>
      <Sheet open={isOpen} onOpenChange={(next) => (next ? void setParams({ new: 1 }) : close())}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 bg-card p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-6 py-5 text-left">
            <SheetTitle>New boat</SheetTitle>
            <SheetDescription className="sr-only">What starts a boat: its name, owner and region.</SheetDescription>
          </SheetHeader>

          <form id="new-boat-form" onSubmit={submit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="space-y-1.5">
              <Label htmlFor="boat-name">Name</Label>
              <Input
                id="boat-name"
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Kismet"
                maxLength={120}
                autoFocus
                className="rounded-xl"
              />
              {message("name")}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Make</Label>
                <MakePicker
                  mode="add"
                  catalog={catalog}
                  value={values.make}
                  onChange={(next) => setValues((v) => ({ ...v, make: next, model: next === v.make ? v.model : "" }))}
                  className="h-10 rounded-xl"
                />
                {message("make")}
              </div>
              <div className="space-y-1.5">
                <Label>Model</Label>
                <ModelPicker
                  mode="add"
                  catalog={catalog}
                  make={values.make}
                  value={values.model}
                  onChange={(next) => set("model", next)}
                  className="h-10 rounded-xl"
                />
                {message("model")}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={values.category} onValueChange={(v) => set("category", v as Category)}>
                  <SelectTrigger className="h-10 rounded-xl">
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
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="boat-length">Length (ft)</Label>
                <Input
                  id="boat-length"
                  inputMode="numeric"
                  value={values.lengthFt}
                  onChange={(e) => set("lengthFt", e.target.value.replace(/\D/g, ""))}
                  placeholder="55"
                  className="rounded-xl"
                />
                {message("lengthFt")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="boat-guests">Guests (up to)</Label>
                <Input
                  id="boat-guests"
                  inputMode="numeric"
                  value={values.capacity}
                  onChange={(e) => set("capacity", e.target.value.replace(/\D/g, ""))}
                  placeholder="12"
                  className="rounded-xl"
                />
                {message("capacity")}
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Region</legend>
              <div className="-mx-1 max-w-full overflow-x-auto px-1 pt-1 [scrollbar-width:none]">
                <SegmentedPills
                  label="Region"
                  options={activeRegions.map((r) => ({ value: r.id, label: r.name }))}
                  value={values.regionId}
                  onChange={(next) => set("regionId", next)}
                />
              </div>
              {message("regionId")}
            </fieldset>

            <div className="space-y-1.5">
              <Label>Owner</Label>
              <OwnerAccountPicker
                owners={owners}
                value={values.ownerAccountId}
                onChange={(id) => set("ownerAccountId", id)}
                onNewOwner={(search) => setOwnerDialog(search)}
                invalid={Boolean(errors.ownerAccountId)}
                className="h-10 rounded-xl"
              />
              {message("ownerAccountId")}
            </div>

            {owner?.isHouse ? (
              <p className="text-sm text-muted-foreground">KOS fleet boats never ask an owner.</p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Owner approval</legend>
                <div className="-mx-1 max-w-full overflow-x-auto px-1 pt-1 [scrollbar-width:none]">
                  <SegmentedPills
                    label="Owner approval"
                    options={OWNER_APPROVAL_CHOICES}
                    value={values.ownerApproval}
                    onChange={(next) => set("ownerApproval", next)}
                  />
                </div>
                {message("ownerApproval")}
              </fieldset>
            )}

            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </form>

          <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
            <Button type="button" variant="glass" className="border-0" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="new-boat-form" className="rounded-full px-5 font-semibold" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Add boat
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <NewOwnerDialog
        open={ownerDialog !== null}
        onOpenChange={(next) => !next && setOwnerDialog(null)}
        initialName={ownerDialog ?? ""}
        onCreated={(created) => {
          setOwners((list) => [...list, created]);
          set("ownerAccountId", created.id);
        }}
      />
    </>
  );
}
