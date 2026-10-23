"use client";

import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { EditableField } from "@/shared/components/EditableField";
import { GlassPanel } from "@/shared/admin/components/glass";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import type { CustomerPageVM } from "../customers.data";
import { updateCustomerAction } from "../customers.actions";
import { sourceLabel, teamDate } from "./customer-presentation";

function ReadOnlyRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-border py-4 last:border-b-0">
      <p className="text-sm font-medium text-primary">{label}</p>
      <div className="mt-0.5 text-[15px] text-foreground">{children}</div>
    </div>
  );
}

/** Marketing email (rule 14.2): consent newer than any unsubscribe counts. */
function marketingLine(c: CustomerPageVM["customer"]): string {
  const consent = c.marketingConsentAt;
  const unsubscribed = c.marketingUnsubscribedAt;
  if (consent && (!unsubscribed || unsubscribed < consent)) {
    return `Subscribed since ${teamDate(consent)}${c.marketingConsentSource ? ` (${c.marketingConsentSource})` : ""}`;
  }
  if (unsubscribed) return `Unsubscribed ${teamDate(unsubscribed)}`;
  return "Not subscribed";
}

/** Texts (rule 14.1): a STOP reply wins until START. */
function smsLine(c: CustomerPageVM["customer"]): string {
  if (c.smsOptedOutAt) return `Replied STOP on ${teamDate(c.smsOptedOutAt)}`;
  if (c.smsConsentAt) return `Agreed ${teamDate(c.smsConsentAt)}${c.smsConsentSource ? ` (${c.smsConsentSource})` : ""}`;
  return "Not agreed";
}

/**
 * The customer's details, each row edited in place (the person page's row
 * editing). Consent is shown, not edited here: guests change it themselves,
 * and STOP replies and unsubscribes arrive on their own.
 */
export function CustomerDetailsCard({
  customer,
  hasAccount,
  canEdit,
  stripeHref,
}: {
  customer: CustomerPageVM["customer"];
  hasAccount: boolean;
  canEdit: boolean;
  stripeHref: string | null;
}) {
  const save = (values: Record<string, string | null>) => updateCustomerAction(customer.id, values);
  const phone = formatPhoneNumberForDisplay(customer.phone) || null;

  if (!canEdit) {
    return (
      <GlassPanel title="Details" className="gap-0 px-5 pb-1">
        <ReadOnlyRow label="Name">{customer.name}</ReadOnlyRow>
        <ReadOnlyRow label="Email">{customer.email ?? "Not provided"}</ReadOnlyRow>
        <ReadOnlyRow label="Phone">{phone ?? "Not provided"}</ReadOnlyRow>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel title="Details" className="gap-0 px-5 pb-1">
      <EditableField
        label="Name"
        fields={[{ key: "name", label: "Name", required: true }]}
        values={{ name: customer.name }}
        onSave={save}
      />
      <EditableField
        label="Email"
        fields={[{ key: "email", label: "Email", type: "email" }]}
        values={{ email: customer.email }}
        editDescription={
          hasAccount
            ? "This is the customer record's email. Their sign-in email is changed on their user page."
            : "Signing in with this email links their account to this customer."
        }
        onSave={save}
      />
      <EditableField
        label="Phone"
        fields={[{ key: "phone", label: "Phone", type: "tel", placeholder: "+1 305 555 0123" }]}
        values={{ phone: customer.phone }}
        displayValue={phone}
        onSave={save}
      />
      <EditableField
        label="Company"
        fields={[{ key: "company", label: "Company" }]}
        values={{ company: customer.company }}
        onSave={save}
      />
      <EditableField
        label="Instagram or WhatsApp"
        fields={[{ key: "socialHandle", label: "Handle" }]}
        values={{ socialHandle: customer.socialHandle }}
        onSave={save}
      />
      <EditableField
        label="Notes"
        fields={[{ key: "notes", label: "Notes", type: "textarea" }]}
        values={{ notes: customer.notes }}
        description="Only staff see these."
        onSave={save}
      />
      {customer.relayEmail ? <ReadOnlyRow label="Marketplace relay email">{customer.relayEmail}</ReadOnlyRow> : null}
      <ReadOnlyRow label="Marketing email">{marketingLine(customer)}</ReadOnlyRow>
      <ReadOnlyRow label="Texts">{smsLine(customer)}</ReadOnlyRow>
      <ReadOnlyRow label="Came from">
        {sourceLabel(customer.source)}, {teamDate(customer.createdAt)}
      </ReadOnlyRow>
      {stripeHref ? (
        <ReadOnlyRow label="Stripe customer">
          <a
            href={stripeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-foreground underline-offset-4 hover:underline"
          >
            Open in Stripe
            <ExternalLink className="size-3.5" />
          </a>
        </ReadOnlyRow>
      ) : null}
    </GlassPanel>
  );
}
