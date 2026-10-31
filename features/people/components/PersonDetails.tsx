"use client";

import { ExternalLink } from "lucide-react";
import { updateBrokerAction } from "@/features/commissions/brokers.actions";
import { updateCustomerAction } from "@/features/customers/customers.actions";
import { updateUserDetails } from "@/features/users/user.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditableField } from "@/shared/components/EditableField";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { isPlaceholderEmail } from "@/shared/lib/utils/people-display";
import type { PersonPageVM } from "../people.types";
import { firstContactWords } from "./people-presentation";
import { ReadOnlyRow, VerifiedChip } from "./PersonRows";

const phoneText = (p: string | null | undefined) => formatPhoneNumberForDisplay(p) || null;

function StripeRow({ href }: { href: string }) {
  return (
    <ReadOnlyRow label="Stripe customer">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-foreground underline-offset-4 hover:underline"
      >
        Open in Stripe
        <ExternalLink className="size-3.5" />
      </a>
    </ReadOnlyRow>
  );
}

/** The login signs in with the guest's own email: one row says both, with the login's Verified. */
export function sameLoginEmail(person: PersonPageVM): boolean {
  const login = person.account?.email;
  const theirs = person.customer?.email;
  return Boolean(login && theirs && login.toLowerCase() === theirs.toLowerCase());
}

/**
 * A guest's contact details: the customer record's rows, then how they
 * first reached KOS. When their login signs in with the same email, its
 * Verified sits on the Email row (Login details writes the sign-in email out
 * only when it differs).
 */
function CustomerRows({ person }: { person: PersonPageVM }) {
  const c = person.customer!;
  const save = (values: Record<string, string | null>) => updateCustomerAction(c.id, values);
  const same = sameLoginEmail(person);
  const firstContact = (
    <ReadOnlyRow label="First contact">{firstContactWords(c.source)}</ReadOnlyRow>
  );

  if (!person.can.editCustomer) {
    return (
      <>
        <ReadOnlyRow label="Email">{c.email ?? "Not provided"}</ReadOnlyRow>
        <ReadOnlyRow label="Phone">{phoneText(c.phone) ?? "Not provided"}</ReadOnlyRow>
        {firstContact}
      </>
    );
  }
  return (
    <>
      <EditableField
        label="Name"
        fields={[{ key: "name", label: "Name", required: true }]}
        values={{ name: c.name }}
        onSave={save}
      />
      <EditableField
        label="Email"
        fields={[{ key: "email", label: "Email", type: "email" }]}
        values={{ email: c.email }}
        aside={
          same && person.account ? <VerifiedChip verified={person.account.emailVerified} /> : null
        }
        editDescription={
          person.hasLogin
            ? "Where KOS writes to them. It doesn't change the email they sign in with."
            : "Signing in with this email links their login to them."
        }
        onSave={save}
      />
      <EditableField
        label="Phone"
        fields={[{ key: "phone", label: "Phone", type: "tel", placeholder: "+1 305 555 0123" }]}
        values={{ phone: c.phone }}
        displayValue={phoneText(c.phone)}
        onSave={save}
      />
      <OptionalRows person={person} />
      {firstContact}
      {c.relayEmail ? (
        <ReadOnlyRow label="Marketplace relay email">{c.relayEmail}</ReadOnlyRow>
      ) : null}
    </>
  );
}

/** A guest's optional details: the row's label, the word an empty row offers, the input's label. */
const OPTIONAL = [
  { key: "company", label: "Company", offer: "company", input: "Company" },
  { key: "socialHandle", label: "Instagram or WhatsApp", offer: "Instagram", input: "Handle" },
  { key: "notes", label: "Notes", offer: "notes", input: "Notes" },
] as const;

/**
 * A guest's company, handle and notes: each one they have is its own row;
 * two or more that are empty are one row ("Add company, Instagram or
 * notes") whose pencil opens them together, so a new guest's Details isn't a
 * stack of "Not provided".
 */
function OptionalRows({ person }: { person: PersonPageVM }) {
  const c = person.customer!;
  const save = (values: Record<string, string | null>) => updateCustomerAction(c.id, values);
  const filled = OPTIONAL.filter((f) => c[f.key]?.trim());
  const empty = OPTIONAL.filter((f) => !c[f.key]?.trim());
  const row = (f: (typeof OPTIONAL)[number]) => (
    <EditableField
      key={f.key}
      label={f.label}
      fields={[{ key: f.key, label: f.input, type: f.key === "notes" ? "textarea" : undefined }]}
      values={{ [f.key]: c[f.key] }}
      description={f.key === "notes" ? "Only staff see these." : undefined}
      onSave={save}
    />
  );
  const offer = empty.map((f) => f.offer);
  return (
    <>
      {filled.map(row)}
      {empty.length === 1 ? row(empty[0]) : null}
      {empty.length > 1 ? (
        <EditableField
          label="More about them"
          fields={empty.map((f) => ({
            key: f.key,
            label: f.label,
            type: f.key === "notes" ? ("textarea" as const) : undefined,
          }))}
          values={Object.fromEntries(empty.map((f) => [f.key, null]))}
          empty={`Add ${offer.slice(0, -1).join(", ")} or ${offer.at(-1)}`}
          editDescription={
            empty.some((f) => f.key === "notes") ? "Only staff see notes." : undefined
          }
          onSave={save}
        />
      ) : null}
    </>
  );
}

/** Someone with a login and no customer record (staff, captains): the login's rows. */
function LoginRows({ person }: { person: PersonPageVM }) {
  const a = person.account!;
  const save = (values: Record<string, string | null>) => updateUserDetails(a.id, values);
  // A stand-in login address (a captain's) isn't an email to show or to verify.
  const placeholder = isPlaceholderEmail(a.email);
  if (!person.can.editLogin) {
    return (
      <>
        <ReadOnlyRow label="Email">
          {placeholder ? <span className="text-muted-foreground">No email on file</span> : a.email}
        </ReadOnlyRow>
        <ReadOnlyRow label="Phone">{phoneText(a.phoneNumber) ?? "Not provided"}</ReadOnlyRow>
      </>
    );
  }
  return (
    <>
      <EditableField
        label="Name"
        fields={[
          { key: "firstName", label: "First name", required: true, half: true },
          { key: "lastName", label: "Last name", required: true, half: true },
        ]}
        values={{ firstName: a.firstName, lastName: a.lastName }}
        displayValue={[a.firstName, a.lastName].filter(Boolean).join(" ") || null}
        onSave={save}
      />
      <EditableField
        label="Email"
        fields={[{ key: "email", label: "Email", type: "email", required: true }]}
        values={{ email: placeholder ? null : a.email }}
        empty="No email on file"
        aside={placeholder ? null : <VerifiedChip verified={a.emailVerified} />}
        editDescription="Nothing is emailed. It shows Unverified until they confirm it with a code from their account."
        onSave={save}
      />
      <EditableField
        label="Phone"
        fields={[
          { key: "phoneNumber", label: "Phone", type: "tel", placeholder: "+1 305 555 0123" },
        ]}
        values={{ phoneNumber: a.phoneNumber }}
        displayValue={phoneText(a.phoneNumber)}
        aside={a.phoneNumber ? <VerifiedChip verified={a.phoneVerified} /> : null}
        onSave={save}
      />
    </>
  );
}

/**
 * A broker with no login: the broker record's rows (when it was added is in
 * the header; their rate and team are Money > Commissions' Broker rates).
 */
function BrokerRows({ person }: { person: PersonPageVM }) {
  const b = person.broker!;
  const save = (values: Record<string, string | null>) =>
    updateBrokerAction(person.id, b.id, values);
  if (!person.can.editCommission) {
    return (
      <>
        <ReadOnlyRow label="Email">{b.email ?? "Not provided"}</ReadOnlyRow>
        <ReadOnlyRow label="Phone">{phoneText(b.phone) ?? "Not provided"}</ReadOnlyRow>
      </>
    );
  }
  return (
    <>
      <EditableField
        label="Name"
        fields={[{ key: "name", label: "Name or agency", required: true }]}
        values={{ name: b.name }}
        onSave={save}
      />
      <EditableField
        label="Email"
        fields={[{ key: "email", label: "Email", type: "email" }]}
        values={{ email: b.email }}
        onSave={save}
      />
      <EditableField
        label="Phone"
        fields={[{ key: "phone", label: "Phone", type: "tel", placeholder: "+1 305 555 0123" }]}
        values={{ phone: b.phone }}
        displayValue={phoneText(b.phone)}
        onSave={save}
      />
      <EditableField
        label="Notes"
        fields={[{ key: "notes", label: "Notes", type: "textarea" }]}
        values={{ notes: b.notes }}
        description="Only staff see these."
        onSave={save}
      />
    </>
  );
}

/**
 * The person's details, each row edited in place: a guest's customer record,
 * else their login, else a broker record with no login. The name is the
 * page's title, so its row here is there for its pencil: a viewer who can't
 * edit gets none.
 */
export function PersonDetails({ person }: { person: PersonPageVM }) {
  return (
    <GlassPanel title="Details" rows>
      {person.customer ? (
        <CustomerRows person={person} />
      ) : person.account ? (
        <LoginRows person={person} />
      ) : person.broker ? (
        <BrokerRows person={person} />
      ) : null}
      {person.stripeHref ? <StripeRow href={person.stripeHref} /> : null}
    </GlassPanel>
  );
}
