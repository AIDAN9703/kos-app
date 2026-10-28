"use client";

import { SegmentedPills } from "@/shared/admin/filters";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { OWNER_KIND_LABELS } from "../../owner-accounts.constants";
import type { OwnerAccountKind } from "../../owner-accounts.types";

export interface OwnerFormValues {
  name: string;
  kind: OwnerAccountKind;
  contactEmail: string;
  contactPhone: string;
  zelleContact: string;
  adminNotes: string;
}

export const EMPTY_OWNER: OwnerFormValues = {
  name: "",
  kind: "INDIVIDUAL",
  contactEmail: "",
  contactPhone: "",
  zelleContact: "",
  adminNotes: "",
};

/** The form values as the server expects them. */
export function ownerInput(v: OwnerFormValues) {
  return v;
}

const KINDS = (Object.keys(OWNER_KIND_LABELS) as OwnerAccountKind[]).map((k) => ({
  value: k,
  label: OWNER_KIND_LABELS[k],
}));

/** Who the owner is, how to reach them, and how KOS pays them. */
export function OwnerForm({
  values,
  onChange,
  errors = {},
}: {
  values: OwnerFormValues;
  onChange: (next: OwnerFormValues) => void;
  errors?: Record<string, string[] | undefined>;
}) {
  const set =
    <K extends keyof OwnerFormValues>(key: K) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange({ ...values, [key]: e.target.value as OwnerFormValues[K] });

  return (
    <>
      <Field label="Name" htmlFor="owner-name" required error={errors.name?.[0]}>
        <Input
          id="owner-name"
          value={values.name}
          onChange={set("name")}
          placeholder="Jane Smith, or Blue Water Charters LLC"
          maxLength={120}
          aria-invalid={errors.name ? true : undefined}
        />
      </Field>
      <Field label="Type">
        <SegmentedPills
          label="Type"
          size="sm"
          className="self-start"
          options={KINDS}
          value={values.kind}
          onChange={(kind) => onChange({ ...values, kind })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Contact email"
          htmlFor="owner-email"
          optional
          hint="Where invites and requests go."
          error={errors.contactEmail?.[0]}
        >
          <Input
            id="owner-email"
            type="email"
            value={values.contactEmail}
            onChange={set("contactEmail")}
            placeholder="name@example.com"
            aria-invalid={errors.contactEmail ? true : undefined}
          />
        </Field>
        <Field
          label="Contact phone"
          htmlFor="owner-phone"
          optional
          error={errors.contactPhone?.[0]}
        >
          <Input
            id="owner-phone"
            type="tel"
            value={values.contactPhone}
            onChange={set("contactPhone")}
            placeholder="+1 305 555 0123"
            aria-invalid={errors.contactPhone ? true : undefined}
          />
        </Field>
      </div>
      <Field
        label="Zelle"
        htmlFor="owner-zelle"
        optional
        hint="The email or phone their Zelle uses, if they're paid by Zelle. Direct deposit is set up by the owner in their portal, on Stripe's site."
        error={errors.zelleContact?.[0]}
      >
        <Input
          id="owner-zelle"
          value={values.zelleContact}
          onChange={set("zelleContact")}
          placeholder="jane@example.com"
          maxLength={200}
          aria-invalid={errors.zelleContact ? true : undefined}
        />
      </Field>
      <Field label="Notes" htmlFor="owner-notes" optional hint="Only KOS sees these.">
        <Textarea
          id="owner-notes"
          value={values.adminNotes}
          onChange={set("adminNotes")}
          maxLength={2000}
        />
      </Field>
    </>
  );
}
