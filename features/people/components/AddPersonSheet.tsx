"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { addBrokerAction } from "@/features/commissions/brokers.actions";
import { RATE_HINT } from "@/features/commissions/domain/broker-rates";
import { NewOwnerDialog } from "@/features/owner-accounts/components/admin/NewOwnerButton";
import { createUser } from "@/features/users/user.actions";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { SegmentedPills } from "@/shared/admin/filters";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { ADMIN_MEMBERS_HREF } from "@/shared/lib/constants/navigation-data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { addGuestAction } from "../people.actions";
import type { AddPersonChoices } from "../people.types";
import { peopleSearchParams } from "../searchParams";

type What = "guest" | "owner" | "captain" | "crew" | "broker";

const WHAT: { value: What; label: string }[] = [
  { value: "guest", label: "Guest" },
  { value: "owner", label: "Owner" },
  { value: "captain", label: "Captain" },
  { value: "crew", label: "Crew" },
  { value: "broker", label: "Broker" },
];

const EMPTY = {
  name: "",
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  commissionPercent: "",
};
type Key = keyof typeof EMPTY;

/** Who signs in: they get an email saying how (a code by email; a password is optional). */
const needsLogin = (what: What) => what === "captain" || what === "crew" || what === "broker";

/** Emailed how to sign in as soon as they're added. */
const emailedNow = (what: What) => what === "broker";

/**
 * Add person (PORTALS 9.6), from the right-hand sheet at ?new=1: name, email,
 * phone and "What are they?".
 * - A guest is a customer with no login; someone already known by that email
 *   or phone opens instead of being added twice.
 * - An owner opens the New owner sheet; on the Owners pill (?role=owner) the
 *   + (New owner) opens it straight away.
 * - Captains, crew and brokers get a login and an email saying how to sign
 *   in. Brokers are emailed straight away; captains and crew then fill in
 *   their profile on their page, and saving it sends theirs, so it names the
 *   role.
 * - A broker comes with their commission rate (required: with none, their
 *   trips earn nothing). An earlier broker record with no login and their
 *   email becomes theirs. An email that's already someone's login is
 *   refused, with a link to their page (Broker is turned on in Access there).
 * Brokers show only to a super admin (`can`). KOS's own staff are invited
 * from Settings > Workspace members: a super admin (team:manage) sees one
 * line pointing there.
 */
export function AddPersonSheet({ can }: { can: AddPersonChoices }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useQueryState("new", peopleSearchParams.new);
  const [role] = useQueryState("role", peopleSearchParams.role);
  const ownerStraight = open === 1 && role === "owner";
  const [what, setWhat] = useState<What>("guest");
  const [values, setValues] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  // The person whose login already has the email typed (Add person > Broker refused it).
  const [existingPersonId, setExistingPersonId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [ownerOpen, setOwnerOpen] = useState(false);
  // Staff are invited from Settings > Workspace members, whose doors are a super admin's.
  const invitesStaff = useAdminCan()({ team: ["manage"] });
  const offered = WHAT.filter(({ value }) => (value === "broker" ? can.broker : true));

  const reset = () => {
    setWhat("guest");
    setValues(EMPTY);
    setExistingPersonId(null);
    setError(null);
    setFieldErrors({});
  };
  const close = () => {
    void setOpen(null);
    reset();
  };

  function done<T>(result: ActionResponse<T>, href: (data: T) => string) {
    setSaving(false);
    if (!result.success || result.data === undefined) {
      setError(result.error ?? "That didn't save.");
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    toast({ title: result.message ?? "Added" });
    // Not close(): its own URL update (dropping ?new) can land after this push
    // and put the admin back on the list instead of the new person's page.
    // Leaving the list closes the sheet.
    router.push(href(result.data));
  }

  async function submit() {
    setError(null);
    setFieldErrors({});
    setExistingPersonId(null);
    if (what === "owner") {
      // The sheet steps aside for the New owner sheet (the name typed carries over).
      void setOpen(null);
      setOwnerOpen(true);
      return;
    }
    setSaving(true);
    if (what === "guest") {
      const result = await addGuestAction({
        name: values.name,
        email: values.email,
        phone: values.phone,
      });
      done(result, (d) => `/admin/directory/${d.customerId}`);
    } else if (what === "broker") {
      const result = await addBrokerAction({
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        phoneNumber: values.phone.trim() || null,
        commissionPercent: values.commissionPercent,
      });
      if (!result.success && result.data) setExistingPersonId(result.data.userId);
      done(result, (d) => `/admin/directory/${d.userId}`);
    } else {
      const result = await createUser({
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        phoneNumber: values.phone.trim() || null,
      });
      // Captains and crew go on to their profile, which their page opens.
      done(result, (d) => `/admin/directory/${d.id}?promote=${what}`);
    }
  }

  /** One text field: the label over the input, its error under it. */
  const field = (
    key: Key,
    label: string,
    {
      optional = false,
      hint,
      ...props
    }: React.ComponentProps<typeof Input> & { optional?: boolean; hint?: string } = {}
  ) => {
    const id = `add-person-${key}`;
    const message = fieldErrors[key === "phone" && needsLogin(what) ? "phoneNumber" : key]?.[0];
    return (
      <Field
        label={label}
        htmlFor={id}
        optional={optional}
        required={props.required}
        hint={hint}
        error={message}
      >
        <Input
          id={id}
          value={values[key]}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          aria-invalid={message ? true : undefined}
          aria-describedby={message || hint ? `${id}-message` : undefined}
          disabled={saving}
          autoComplete="off"
          {...props}
        />
      </Field>
    );
  };

  return (
    <>
      <FormSheet
        open={open === 1 && !ownerStraight}
        onOpenChange={(next) => (next ? void setOpen(1) : close())}
        title="Add person"
        description="Who they are and how to reach them."
        submitLabel={what === "owner" ? "Continue" : "Add"}
        savingLabel="Adding…"
        saving={saving}
        error={error}
        onSubmit={() => void submit()}
      >
        <Field label="What are they?">
          <SegmentedPills
            label="What are they?"
            size="sm"
            options={offered}
            value={what}
            onChange={(next) => {
              setWhat(next);
              setExistingPersonId(null);
              setError(null);
              setFieldErrors({});
            }}
          />
        </Field>
        {invitesStaff ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            Adding someone to your workspace?{" "}
            <Link
              href={`${ADMIN_MEMBERS_HREF}?invite=1`}
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              Invite them from Settings &gt; Workspace members.
            </Link>
          </p>
        ) : null}

        {what === "owner" ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            An owner is a person or a business whose boats KOS runs. Continue to set them up.
          </p>
        ) : needsLogin(what) ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("firstName", "First name", { required: true, autoFocus: true })}
              {field("lastName", "Last name", { required: true })}
            </div>
            {field("email", "Email", {
              type: "email",
              required: true,
              placeholder: "name@example.com",
              hint: emailedNow(what)
                ? "They'll get an email to sign in with a code. A password is optional."
                : "They'll get an email to sign in once their profile is saved.",
            })}
            {existingPersonId ? (
              <Link
                href={`/admin/directory/${existingPersonId}`}
                className="self-start text-sm font-medium text-foreground underline-offset-4 hover:underline"
              >
                Open their page
              </Link>
            ) : null}
            {field("phone", "Phone", {
              type: "tel",
              optional: true,
              placeholder: "+1 305 555 0123",
            })}
            {what === "broker"
              ? field("commissionPercent", "Commission %", {
                  required: true,
                  inputMode: "decimal",
                  placeholder: "10",
                  className: "sm:w-32",
                  hint: RATE_HINT,
                })
              : null}
          </>
        ) : (
          <>
            {field("name", "Name", { required: true, autoFocus: true })}
            {field("email", "Email", {
              type: "email",
              optional: true,
              placeholder: "name@example.com",
            })}
            {field("phone", "Phone", {
              type: "tel",
              optional: true,
              placeholder: "+1 305 555 0123",
            })}
          </>
        )}
      </FormSheet>

      <NewOwnerDialog
        open={ownerOpen || ownerStraight}
        onOpenChange={(next) => {
          setOwnerOpen(next);
          if (!next) {
            if (ownerStraight) void setOpen(null);
            reset();
          }
        }}
        initialName={values.name}
        onCreated={(owner) => {
          reset();
          router.push(`/admin/directory/owners/${owner.id}`);
        }}
      />
    </>
  );
}
