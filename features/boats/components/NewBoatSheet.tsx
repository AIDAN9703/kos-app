"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import type { CatalogMake } from "@/features/boat-catalog/boat-catalog.types";
import { MakePicker, ModelPicker } from "@/features/boat-catalog/components/CatalogPicker";
import { createBoat } from "@/features/boats/boat.actions";
import { categoryLabel } from "@/features/boats/boat-presentation";
import { NewOwnerDialog } from "@/features/owner-accounts/components/admin/NewOwnerButton";
import { OwnerAccountPicker } from "@/features/owner-accounts/components/OwnerAccountPicker";
import type { OwnerAccountOption } from "@/features/owner-accounts/owner-accounts.types";
import { pickableRegions } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { boatCategoryEnum } from "@/database/schema/enums";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import type { RegionId } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { boatSearchParams } from "../searchParams";

type Category = (typeof boatCategoryEnum.enumValues)[number];

const EMPTY = {
  name: "",
  make: "",
  model: "",
  category: "YACHT" as Category,
  lengthFt: "",
  capacity: "",
  regionId: null as RegionId | null,
  ownerAccountId: "",
};

/**
 * New boat (PORTALS 9.8, wave 3), the right-hand sheet at /admin/boats?new=1
 * (with the owner filter's owner already picked): only what starts a boat. It's made hidden, and
 * the boat page opens to finish it: rates, photos, rules, then Live.
 * - The owner is required, with New owner in the picker.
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
  const set = <K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const close = () => void setParams({ new: null });

  async function submit() {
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
    });
    setSaving(false);
    if (!result.success || !result.data) {
      setErrors(result.fieldErrors ?? {});
      setError(result.fieldErrors ? null : (result.error ?? "Couldn't add the boat."));
      return;
    }
    toast({
      title: `${values.name.trim()} added`,
      description: "It's hidden until you turn it on.",
    });
    router.push(`/admin/boats/${result.data.id}`);
  }

  const fieldError = (key: string) => errors[key]?.[0];

  return (
    <>
      <FormSheet
        open={isOpen}
        onOpenChange={(next) => (next ? void setParams({ new: 1 }) : !saving && close())}
        title="New boat"
        description="Its name, owner and region. The boat page opens next to finish it."
        submitLabel="Add boat"
        savingLabel="Adding…"
        saving={saving}
        error={error}
        onSubmit={submit}
      >
        <Field label="Name" htmlFor="boat-name" error={fieldError("name")}>
          <Input
            id="boat-name"
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Kismet"
            maxLength={120}
            autoFocus
            aria-invalid={Boolean(fieldError("name"))}
            aria-describedby="boat-name-message"
          />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Make" htmlFor="boat-make" optional error={fieldError("make")}>
            <MakePicker
              id="boat-make"
              mode="add"
              catalog={catalog}
              value={values.make}
              onChange={(next) =>
                setValues((v) => ({ ...v, make: next, model: next === v.make ? v.model : "" }))
              }
              invalid={Boolean(fieldError("make"))}
            />
          </Field>
          <Field label="Model" htmlFor="boat-model" optional error={fieldError("model")}>
            <ModelPicker
              id="boat-model"
              mode="add"
              catalog={catalog}
              make={values.make}
              value={values.model}
              onChange={(next) => set("model", next)}
              invalid={Boolean(fieldError("model"))}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Type" htmlFor="boat-type">
            <Select value={values.category} onValueChange={(v) => set("category", v as Category)}>
              <SelectTrigger id="boat-type">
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
          </Field>
          <Field label="Length in feet" htmlFor="boat-length" error={fieldError("lengthFt")}>
            <Input
              id="boat-length"
              inputMode="numeric"
              value={values.lengthFt}
              onChange={(e) => set("lengthFt", e.target.value.replace(/\D/g, ""))}
              placeholder="55"
              aria-invalid={Boolean(fieldError("lengthFt"))}
              aria-describedby="boat-length-message"
              className="tabular-nums"
            />
          </Field>
          <Field label="Guest limit" htmlFor="boat-guests" error={fieldError("capacity")}>
            <Input
              id="boat-guests"
              inputMode="numeric"
              value={values.capacity}
              onChange={(e) => set("capacity", e.target.value.replace(/\D/g, ""))}
              placeholder="12"
              aria-invalid={Boolean(fieldError("capacity"))}
              aria-describedby="boat-guests-message"
              className="tabular-nums"
            />
          </Field>
        </div>

        <Field label="Region" htmlFor="boat-region" error={fieldError("regionId")}>
          <Select value={values.regionId ?? ""} onValueChange={(v) => set("regionId", v)}>
            <SelectTrigger
              id="boat-region"
              aria-invalid={Boolean(fieldError("regionId"))}
              aria-describedby="boat-region-message"
            >
              <SelectValue placeholder="Pick a region" />
            </SelectTrigger>
            <SelectContent>
              {pickableRegions(regions, values.regionId).map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field
          label="Owner"
          error={fieldError("ownerAccountId")}
          hint={
            owner?.isHouse
              ? "The team calls a KOS fleet boat's owner to confirm each booking."
              : null
          }
        >
          <OwnerAccountPicker
            owners={owners}
            value={values.ownerAccountId}
            onChange={(id) => set("ownerAccountId", id)}
            onNewOwner={(search) => setOwnerDialog(search)}
            invalid={Boolean(fieldError("ownerAccountId"))}
          />
        </Field>
      </FormSheet>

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
