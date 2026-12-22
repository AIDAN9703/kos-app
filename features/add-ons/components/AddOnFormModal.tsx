"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { Textarea } from "@/shared/components/ui/textarea";
import { Switch } from "@/shared/components/ui/switch";
import { Field, FieldGroup } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { addOnCategoryEnum } from "@/database/schema";
import { centsToDollars, dollarsToCents } from "@/shared/lib/utils/money-utils";
import { createAddOn, deleteAddOn, updateAddOn } from "@/features/add-ons/add-on.actions";
import { ADD_ON_CATEGORY_LABELS } from "@/features/add-ons/add-on.constants";
import type { AddOnCategory, AddOnListItem } from "@/features/add-ons/add-on.types";

interface AddOnFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When provided, the modal edits this add-on; otherwise it creates a new one. */
  addOn?: AddOnListItem | null;
  /**
   * Ask for the cost to KOS and the vendor (boat:edit-rates, by someone who
   * sees them). Without it they aren't shown, and the door keeps the stored ones.
   */
  costs?: boolean;
  /**
   * Change the guest price (boat:edit-rates: it's the rate card). Without it
   * the price shows but can't be changed, and the door keeps the stored one.
   */
  prices?: boolean;
  /**
   * Offer Delete on an add-on (boat:delete, as a boat: admins and super
   * admins). Without it there's no Delete; switching it off (Active) stays.
   */
  canDelete?: boolean;
}

const CATEGORIES = addOnCategoryEnum.enumValues as readonly AddOnCategory[];

export function AddOnFormModal({
  open,
  onOpenChange,
  addOn,
  costs = true,
  prices = true,
  canDelete = false,
}: AddOnFormModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{addOn ? addOn.name : "New add-on"}</DialogTitle>
          <DialogDescription>
            Boats pick from the catalog, and each can set its own price and cost.
          </DialogDescription>
        </DialogHeader>
        {/* Dialog content unmounts when closed, so the form starts from the
            add-on's current values every time it opens. */}
        <AddOnForm
          key={addOn?.id ?? "new"}
          addOn={addOn ?? null}
          costs={costs}
          prices={prices}
          canDelete={canDelete}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Blank, or a dollar amount of 0 or more. */
const badAmount = (value: string) => value.trim() !== "" && !(Number(value.trim()) >= 0);

function AddOnForm({
  addOn,
  costs,
  prices,
  canDelete,
  onClose,
}: {
  addOn: AddOnListItem | null;
  costs: boolean;
  prices: boolean;
  canDelete: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const isEdit = !!addOn;

  const [name, setName] = useState(addOn?.name ?? "");
  const [category, setCategory] = useState<AddOnCategory>(
    (addOn?.category as AddOnCategory) ?? "OTHER"
  );
  const [description, setDescription] = useState(addOn?.description ?? "");
  const [priceDollars, setPriceDollars] = useState(
    addOn?.defaultPriceCents != null ? String(centsToDollars(addOn.defaultPriceCents)) : ""
  );
  const [costDollars, setCostDollars] = useState(
    addOn?.defaultCostCents != null ? String(centsToDollars(addOn.defaultCostCents)) : ""
  );
  const [vendor, setVendor] = useState(addOn?.vendor ?? "");
  const [isActive, setIsActive] = useState(addOn?.isActive ?? true);
  const [submitting, setSubmitting] = useState(false);
  // Shown once Save is pressed: on the field it's about, or above the buttons.
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Delete asks once more in place before it goes.
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const nameError = checked && !name.trim() ? "Enter a name." : null;
  const priceError = checked && badAmount(priceDollars) ? "A dollar amount, 0 or more." : null;
  const costError = checked && badAmount(costDollars) ? "A dollar amount, 0 or more." : null;

  const handleDelete = async () => {
    if (!addOn) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await deleteAddOn(addOn.id);
    setSubmitting(false);
    if (result.success) {
      toast({ title: "Add-on deleted" });
      onClose();
      router.refresh();
    } else {
      setError(result.error ?? "That didn't work. Please try again.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecked(true);
    setError(null);
    const trimmedPrice = priceDollars.trim();
    const trimmedCost = costDollars.trim();
    if (!name.trim() || badAmount(trimmedPrice) || badAmount(trimmedCost)) return;
    const payload = {
      name: name.trim(),
      category,
      description: description.trim() || null,
      // Left out without `prices` or `costs`: the door keeps the stored ones.
      ...(prices
        ? { defaultPriceCents: trimmedPrice === "" ? null : dollarsToCents(Number(trimmedPrice)) }
        : {}),
      ...(costs
        ? {
            defaultCostCents: trimmedCost === "" ? null : dollarsToCents(Number(trimmedCost)),
            vendor: vendor.trim() || null,
          }
        : {}),
      isActive,
      sortOrder: addOn?.sortOrder ?? 0,
      imageUrl: null,
    };

    setSubmitting(true);
    const result = isEdit ? await updateAddOn(addOn.id, payload) : await createAddOn(payload);
    setSubmitting(false);

    if (result.success) {
      toast({ title: isEdit ? "Add-on saved" : "Add-on created" });
      onClose();
      router.refresh();
    } else {
      setError(result.error ?? "That didn't work. Please try again.");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <FieldGroup>
        <Field label="Name" htmlFor="addon-name" required error={nameError}>
          <Input
            id="addon-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Cooler with ice"
            aria-invalid={!!nameError}
          />
        </Field>
        <Field label="Category" htmlFor="addon-category">
          <Select value={category} onValueChange={(v) => setCategory(v as AddOnCategory)}>
            <SelectTrigger id="addon-category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {ADD_ON_CATEGORY_LABELS[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field
          label="Description"
          htmlFor="addon-desc"
          optional
          hint="Shown to guests at checkout."
        >
          <Textarea
            id="addon-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A 48-quart cooler, packed with ice and ready on board"
            rows={2}
          />
        </Field>
      </FieldGroup>

      <FieldGroup
        title={costs ? "Price and cost" : "Price"}
        description={
          costs
            ? "The cost and vendor are for the team only. They go on the trip and come off what KOS keeps."
            : undefined
        }
      >
        <div className={costs ? "grid gap-4 sm:grid-cols-2" : "grid gap-4"}>
          <Field
            label="Suggested price"
            htmlFor="addon-price"
            optional
            error={priceError}
            hint={prices ? undefined : "An admin sets the price."}
          >
            <MoneyInput
              id="addon-price"
              type="number"
              min="0"
              step="0.01"
              value={priceDollars}
              disabled={!prices}
              onChange={(e) => setPriceDollars(e.target.value)}
              placeholder={prices ? "45" : undefined}
              aria-invalid={!!priceError}
            />
          </Field>
          {costs ? (
            <Field label="Cost to KOS" htmlFor="addon-cost" optional error={costError}>
              <MoneyInput
                id="addon-cost"
                type="number"
                min="0"
                step="0.01"
                value={costDollars}
                onChange={(e) => setCostDollars(e.target.value)}
                placeholder="20"
                aria-invalid={!!costError}
              />
            </Field>
          ) : null}
        </div>
        {costs ? (
          <Field label="Vendor" htmlFor="addon-vendor" optional hint="Who KOS buys it from.">
            <Input id="addon-vendor" value={vendor} onChange={(e) => setVendor(e.target.value)} />
          </Field>
        ) : null}
      </FieldGroup>

      <FieldGroup>
        <label className="flex cursor-pointer items-center justify-between gap-4">
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">Active</span>
            <span className="block text-[13px] text-muted-foreground">
              Inactive add-ons can&apos;t be offered on boats.
            </span>
          </span>
          <Switch checked={isActive} onCheckedChange={setIsActive} />
        </label>
      </FieldGroup>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {confirmingDelete ? (
        <p className="text-sm text-muted-foreground">
          Boats that offer it lose it. Press Delete add-on to go ahead.
        </p>
      ) : null}

      <DialogFooter className="sm:items-center sm:justify-between">
        {/* Delete asks once in place: red words first, then the red button that does it.
            Only for boat:delete (canDelete); anyone else switches it off with Active. */}
        {isEdit && canDelete ? (
          <Button
            type="button"
            variant={confirmingDelete ? "destructive" : "ghost"}
            size="pill"
            className={confirmingDelete ? undefined : "text-destructive hover:text-destructive"}
            onClick={handleDelete}
            onBlur={() => !submitting && setConfirmingDelete(false)}
            disabled={submitting}
          >
            {confirmingDelete ? "Delete add-on" : "Delete"}
          </Button>
        ) : (
          <span className="hidden sm:block" />
        )}
        {/* On a phone Cancel and Save share the row. */}
        <div className="flex gap-2 max-sm:*:flex-1 sm:justify-end">
          <Button type="button" variant="glass" size="pill" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" size="pill" disabled={submitting}>
            {submitting ? "Saving…" : isEdit ? "Save changes" : "Create add-on"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
