"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { updateMailingAddress } from "@/features/marketing/marketing.actions";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";

const ADDRESS_ID = "mailing-address";

/**
 * "Add the address", inside the orange block that says the company's mailing address is missing:
 * typed in right there, by whoever may change settings. The page reads itself again with it.
 */
export function AddAddressButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!address.trim()) return setError("Type the address first.");
    setSaving(true);
    setError(null);
    const result = await updateMailingAddress(address.trim()).catch(() => null);
    setSaving(false);
    if (!result?.success) {
      return setError(result?.error ?? "Couldn't reach the server. Try again.");
    }
    toast({ title: "Address saved" });
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button type="button" variant="ink" size="pill-sm" onClick={() => setOpen(true)}>
        Add the address
      </Button>
      <Dialog open={open} onOpenChange={(o) => !saving && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>The company&apos;s mailing address</DialogTitle>
            <DialogDescription>
              The law asks every marketing email to show one. It goes at the bottom of each.
            </DialogDescription>
          </DialogHeader>
          <Field label="Mailing address" htmlFor={ADDRESS_ID} error={error}>
            <Textarea
              id={ADDRESS_ID}
              rows={3}
              value={address}
              maxLength={600}
              disabled={saving}
              aria-invalid={error !== null}
              aria-describedby={`${ADDRESS_ID}-message`}
              placeholder="Street, City, State ZIP"
              onChange={(e) => {
                setAddress(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button variant="glass" size="pill" disabled={saving} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="pill" disabled={saving} onClick={() => void save()}>
              {saving ? "Saving…" : "Save the address"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
