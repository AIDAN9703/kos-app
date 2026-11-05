"use client";

import { useState } from "react";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { addClientAction } from "../clients.actions";

const EMPTY = { name: "", email: "", phone: "" };
type Key = keyof typeof EMPTY;

/**
 * A broker's Add client (rule 13.3), from the Clients title's +: name, email
 * and phone. The guest is theirs from then on. An email or phone that's
 * anyone else's is refused with the server's words ("Already a KOS guest.
 * Ask the team."); their own client with it is found instead ("Already your
 * client"). Either way `onAdded` gets the client, whose row the list shows.
 */
export function AddClientSheet({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (customerId: string) => void;
}) {
  const { toast } = useToast();
  const [values, setValues] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const close = () => {
    onOpenChange(false);
    setValues(EMPTY);
    setError(null);
    setFieldErrors({});
  };

  async function submit() {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = await addClientAction(values);
    setSaving(false);
    if (!result.success || !result.data) {
      setError(result.error ?? "That didn't save.");
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    toast({ title: result.message ?? "Client added." });
    close();
    onAdded(result.data.customerId);
  }

  /** One text field: the label over the input, its error under it. */
  const field = (
    key: Key,
    label: string,
    { optional = false, ...props }: React.ComponentProps<typeof Input> & { optional?: boolean } = {}
  ) => {
    const id = `add-client-${key}`;
    const message = fieldErrors[key]?.[0];
    return (
      <Field
        label={label}
        htmlFor={id}
        optional={optional}
        required={props.required}
        error={message}
      >
        <Input
          id={id}
          value={values[key]}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${id}-message` : undefined}
          disabled={saving}
          autoComplete="off"
          {...props}
        />
      </Field>
    );
  };

  return (
    <FormSheet
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title="Add client"
      description="Who they are and how to reach them."
      submitLabel="Add"
      savingLabel="Adding…"
      saving={saving}
      error={error}
      onSubmit={() => void submit()}
    >
      {field("name", "Name", { required: true, autoFocus: true })}
      {field("email", "Email", { type: "email", optional: true, placeholder: "name@example.com" })}
      {field("phone", "Phone", { type: "tel", optional: true, placeholder: "+1 305 555 0123" })}
    </FormSheet>
  );
}
