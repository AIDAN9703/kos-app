"use client";

import { useState, useTransition } from "react";
import { FormSheet } from "@/shared/components/FormSheet";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { createOwnerAccountAction } from "../../owner-accounts.actions";
import type { OwnerAccountOption } from "../../owner-accounts.types";
import { EMPTY_OWNER, OwnerForm, ownerInput, type OwnerFormValues } from "./OwnerForm";

/**
 * The New owner sheet, wherever staff need one: Add person, the top bar's +
 * menu, or the New boat form's owner picker (so a missing owner is added without leaving the
 * form). `onCreated` gets the new account.
 */
export function NewOwnerDialog({
  open,
  onOpenChange,
  onCreated,
  initialName = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (owner: OwnerAccountOption) => void;
  initialName?: string;
}) {
  const { toast } = useToast();
  const [values, setValues] = useState<OwnerFormValues>(EMPTY_OWNER);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [wasOpen, setWasOpen] = useState(open);

  // Each opening starts from a blank form (with the name typed into a search, if any).
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValues({ ...EMPTY_OWNER, name: initialName });
      setErrors({});
      setError(null);
    }
  }

  function create(e: React.FormEvent) {
    // The sheet renders in a portal, but React bubbles its submit to a form it sits in (the boat form).
    e.stopPropagation();
    setError(null);
    startTransition(async () => {
      const result = await createOwnerAccountAction(ownerInput(values));
      if (!result.success || !result.data) {
        setErrors(result.fieldErrors ?? {});
        if (!result.fieldErrors) setError(result.error ?? "That didn't work.");
        return;
      }
      toast({ title: result.message ?? "Owner created" });
      onOpenChange(false);
      onCreated({ id: result.data, name: values.name.trim(), isHouse: false });
    });
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="New owner"
      description="Someone (or a business) whose boats KOS manages. Nobody needs a login yet: invite them once their boats are moved over."
      submitLabel="Create owner"
      savingLabel="Creating…"
      saving={pending}
      error={error}
      onSubmit={create}
      size="lg"
    >
      <OwnerForm values={values} onChange={setValues} errors={errors} />
    </FormSheet>
  );
}
