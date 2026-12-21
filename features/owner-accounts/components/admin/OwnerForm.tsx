"use client";

import { SegmentedPills } from "@/shared/admin/filters";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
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
  /** Email them an invite to the owner portal (only with a contact email). */
  invite: boolean;
}

export const EMPTY_OWNER: OwnerFormValues = {
  name: "",
  kind: "INDIVIDUAL",
  contactEmail: "",
  contactPhone: "",
  zelleContact: "",
  adminNotes: "",
  invite: true,
};

/** The form values as the server expects them: the invite goes only with an email. */
export function ownerInput(v: OwnerFormValues) {
  return { ...v, invite: v.invite && v.contactEmail.trim() !== "" };
}

const KINDS = (Object.keys(OWNER_KIND_LABELS) as OwnerAccountKind[]).map((k) => ({
  value: k,
  label: OWNER_KIND_LABELS[k],
}));

/**
 * Which parts of the form the viewer's role may fill in (the door leaves out
 * or refuses the rest): `zelle`, how the owner is paid (payout:view);
 * `contact`, their email, phone and the invite (owner:members: a new owner's
 * contact gets its pay until someone joins as its Owner, and the invite
 * makes them that Owner).
 */
export interface OwnerFormFields {
  zelle: boolean;
  contact: boolean;
}

const ALL_FIELDS: OwnerFormFields = { zelle: true, contact: true };

/**
 * Who the owner is and how to reach them, basic details only: their Zelle is
 * optional, and Send invite (on) shows once an email is typed. Each part
 * shows only to a role that may fill it in (`fields`); without the contact,
 * a line says who adds it.
 */
export function OwnerForm({
  values,
  onChange,
  errors = {},
  fields = ALL_FIELDS,
}: {
  values: OwnerFormValues;
  onChange: (next: OwnerFormValues) => void;
  errors?: Record<string, string[] | undefined>;
  fields?: OwnerFormFields;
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
      {fields.contact ? null : (
        <p className="text-sm text-muted-foreground">
          An admin adds their email and phone and sends the invite: until someone joins as their
          Owner, the owner&apos;s pay emails go there.
        </p>
      )}
      {fields.contact ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Contact email"
            htmlFor="owner-email"
            optional
            hint="Gets every booking request, and the invite."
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
      ) : null}
      {fields.contact && values.contactEmail.trim() ? (
        <label className="flex items-center justify-between gap-3">
          <span className="flex flex-col">
            <span className="text-sm font-medium text-foreground">Send invite</span>
            <span className="text-xs text-muted-foreground">
              We email them an invite to the owner portal.
            </span>
          </span>
          <Switch
            checked={values.invite}
            onCheckedChange={(invite) => onChange({ ...values, invite })}
            aria-label="Send invite"
          />
        </label>
      ) : null}
      {fields.zelle ? (
        <Field
          label="Zelle"
          htmlFor="owner-zelle"
          optional
          hint="The email or phone their Zelle uses, if they're paid by Zelle. It can wait: direct deposit is set up by the owner in their portal, on Stripe's site."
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
      ) : null}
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
