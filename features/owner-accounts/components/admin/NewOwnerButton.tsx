"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { createOwnerAccountAction } from "../../owner-accounts.actions";
import type { OwnerAccountOption } from "../../owner-accounts.types";
import { EMPTY_OWNER, OwnerForm, ownerInput, type OwnerFormValues } from "./OwnerForm";

/**
 * The New owner sheet, wherever staff need one: the Owners page, or the New
 * boat form's owner picker (so a missing owner is added without leaving the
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
  const [pending, startTransition] = useTransition();
  const [wasOpen, setWasOpen] = useState(open);

  // Each opening starts from a blank form (with the name typed into a search, if any).
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValues({ ...EMPTY_OWNER, name: initialName });
      setErrors({});
    }
  }

  function create(e: React.FormEvent) {
    e.preventDefault();
    // The sheet renders in a portal, but React bubbles its submit to a form it sits in (the boat form).
    e.stopPropagation();
    startTransition(async () => {
      const result = await createOwnerAccountAction(ownerInput(values));
      if (!result.success || !result.data) {
        setErrors(result.fieldErrors ?? {});
        if (!result.fieldErrors) {
          toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        }
        return;
      }
      toast({ title: result.message ?? "Owner created" });
      onOpenChange(false);
      onCreated({ id: result.data, name: values.name.trim(), isHouse: false });
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={create} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>New owner</DialogTitle>
            <DialogDescription>
              Someone (or a business) whose boats KOS manages. Nobody needs a login yet: invite them
              once their boats are moved over.
            </DialogDescription>
          </DialogHeader>
          <OwnerForm values={values} onChange={setValues} errors={errors} />
          <DialogFooter>
            <Button
              type="button"
              variant="glass"
              className="border-0"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" className="rounded-full" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Create owner
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Sets up a new owner; their page opens next, to move boats and invite them. */
export function NewOwnerButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button className="h-9 gap-1.5 rounded-full px-4 font-semibold" onClick={() => setOpen(true)}>
        <Plus className="size-3.5" />
        New owner
      </Button>
      <NewOwnerDialog
        open={open}
        onOpenChange={setOpen}
        onCreated={(owner) => router.push(`/admin/owners/${owner.id}`)}
      />
    </>
  );
}
