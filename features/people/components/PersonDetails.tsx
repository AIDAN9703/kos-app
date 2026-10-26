"use client";

import { ExternalLink } from "lucide-react";
import { updateBrokerAction } from "@/features/commissions/brokers.actions";
import { sourceLabel } from "@/features/customers/components/customer-presentation";
import { updateCustomerAction } from "@/features/customers/customers.actions";
import { updateUserDetails } from "@/features/users/user.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditableField } from "@/shared/components/EditableField";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import type { PersonPageVM } from "../people.types";
import { longDate } from "./people-presentation";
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

/** A guest's contact details: the customer record's rows. */
function CustomerRows({ person }: { person: PersonPageVM }) {
  const c = person.customer!;
  const save = (values: Record<string, string | null>) => updateCustomerAction(c.id, values);
  const loginEmail = person.account?.email ?? null;
  const signsInWith = loginEmail && loginEmail.toLowerCase() !== (c.email ?? "").toLowerCase() ? loginEmail : null;

  if (!person.can.editCustomer) {
    return (
      <>
        <ReadOnlyRow label="Name">{c.name}</ReadOnlyRow>
        <ReadOnlyRow label="Email">{c.email ?? "Not provided"}</ReadOnlyRow>
        <ReadOnlyRow label="Phone">{phoneText(c.phone) ?? "Not provided"}</ReadOnlyRow>
      </>
    );
  }
  return (
    <>
      <EditableField label="Name" fields={[{ key: "name", label: "Name", required: true }]} values={{ name: c.name }} onSave={save} />
      <EditableField
        label="Email"
        fields={[{ key: "email", label: "Email", type: "email" }]}
        values={{ email: c.email }}
        editDescription={
          person.hasLogin
            ? "Where KOS writes to them. The email they sign in with is changed under Login."
            : "Signing in with this email links their login to them."
        }
        onSave={save}
      />
      {signsInWith ? <ReadOnlyRow label="Signs in with">{signsInWith}</ReadOnlyRow> : null}
      <EditableField
        label="Phone"
        fields={[{ key: "phone", label: "Phone", type: "tel", placeholder: "+1 305 555 0123" }]}
        values={{ phone: c.phone }}
        displayValue={phoneText(c.phone)}
        onSave={save}
      />
      <EditableField label="Company" fields={[{ key: "company", label: "Company" }]} values={{ company: c.company }} onSave={save} />
      <EditableField
        label="Instagram or WhatsApp"
        fields={[{ key: "socialHandle", label: "Handle" }]}
        values={{ socialHandle: c.socialHandle }}
        onSave={save}
      />
      <EditableField
        label="Notes"
        fields={[{ key: "notes", label: "Notes", type: "textarea" }]}
        values={{ notes: c.notes }}
        description="Only staff see these."
        onSave={save}
      />
      {c.relayEmail ? <ReadOnlyRow label="Marketplace relay email">{c.relayEmail}</ReadOnlyRow> : null}
      <ReadOnlyRow label="Came from">
        {sourceLabel(c.source)}, {longDate(c.createdAt)}
      </ReadOnlyRow>
    </>
  );
}

/** Someone with a login and no customer record (staff, captains): the login's rows. */
function LoginRows({ person }: { person: PersonPageVM }) {
  const a = person.account!;
  const save = (values: Record<string, string | null>) => updateUserDetails(a.id, values);
  if (!person.can.editLogin) {
    return (
      <>
        <ReadOnlyRow label="Name">{person.name}</ReadOnlyRow>
        <ReadOnlyRow label="Email">{a.email}</ReadOnlyRow>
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
        values={{ email: a.email }}
        aside={<VerifiedChip verified={a.emailVerified} />}
        editDescription="They'll get a link to confirm the new address."
        onSave={save}
      />
      <EditableField
        label="Phone"
        fields={[{ key: "phoneNumber", label: "Phone", type: "tel", placeholder: "+1 305 555 0123" }]}
        values={{ phoneNumber: a.phoneNumber }}
        displayValue={phoneText(a.phoneNumber)}
        aside={a.phoneNumber ? <VerifiedChip verified={a.phoneVerified} /> : null}
        onSave={save}
      />
    </>
  );
}

/** A broker with no login: the broker record's rows. */
function BrokerRows({ person }: { person: PersonPageVM }) {
  const b = person.broker!;
  const save = (values: Record<string, string | null>) => updateBrokerAction(person.id, b.id, values);
  if (!person.can.editCommission) {
    return (
      <>
        <ReadOnlyRow label="Name">{b.name}</ReadOnlyRow>
        <ReadOnlyRow label="Email">{b.email ?? "Not provided"}</ReadOnlyRow>
        <ReadOnlyRow label="Phone">{phoneText(b.phone) ?? "Not provided"}</ReadOnlyRow>
      </>
    );
  }
  return (
    <>
      <EditableField label="Name" fields={[{ key: "name", label: "Name or agency", required: true }]} values={{ name: b.name }} onSave={save} />
      <EditableField label="Email" fields={[{ key: "email", label: "Email", type: "email" }]} values={{ email: b.email }} onSave={save} />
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
      <ReadOnlyRow label="Added">{longDate(b.createdAt)}</ReadOnlyRow>
    </>
  );
}

/**
 * The person's details, each row edited in place: a guest's customer record,
 * else their login, else a broker record with no login.
 */
export function PersonDetails({ person }: { person: PersonPageVM }) {
  return (
    <GlassPanel title="Details" className="gap-0 px-5 pb-1">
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
