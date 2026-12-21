"use client";

import { useState, useTransition } from "react";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { FormSheet } from "@/shared/components/FormSheet";
import { SEE_PAYOUTS } from "@/shared/lib/auth/money-access";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { OWNER_MEMBERS } from "../../domain/staff-access";
import { createOwnerAccountAction } from "../../owner-accounts.actions";
import type { OwnerAccountOption } from "../../owner-accounts.types";
import {
  EMPTY_OWNER,
  OwnerForm,
  ownerInput,
  type OwnerFormFields,
  type OwnerFormValues,
} from "./OwnerForm";

/**
 * The New owner sheet, wherever staff need one: Add person, the top bar's +
 * menu, or the New boat form's owner picker (so a missing owner is added without leaving the
 * form). `onCreated` gets the new account. Their Zelle shows only to a role
 * that sees how owners are paid, and their contact and the invite only to
 * one that may route the owner's pay (createOwnerAccount checks both).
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
  const may = useAdminCan();
  const fields: OwnerFormFields = { zelle: may(SEE_PAYOUTS), contact: may(OWNER_MEMBERS) };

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
      onCreated({ id: result.data.ownerAccountId, name: values.name.trim(), isHouse: false });
    });
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="New owner"
      description={
        fields.contact
          ? "Someone (or a business) whose boats KOS manages. Basic details are enough; with an email, they're invited to the owner portal straight away."
          : "Someone (or a business) whose boats KOS manages. Basic details are enough."
      }
      submitLabel="Create owner"
      savingLabel="Creating…"
      saving={pending}
      error={error}
      onSubmit={create}
      size="lg"
    >
      <OwnerForm values={values} onChange={setValues} errors={errors} fields={fields} />
    </FormSheet>
  );
}
