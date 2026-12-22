"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { Send } from "lucide-react";
import { inviteToTeam } from "@/features/users/user.actions";
import { ASSIGNABLE_ROLE_LABELS, type TeamAccess } from "@/features/users/user-roles.constants";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { teamSearchParams } from "../searchParams";
import { INVITE_CHOICES, TeamAccessChoice } from "./TeamAccessChoice";

const EMPTY = { firstName: "", lastName: "", email: "", phone: "" };
type Key = keyof typeof EMPTY;

/** The login an Invite's email already has: the sheet asks before giving it access. */
interface Existing {
  name: string;
  email: string;
  signedIn: boolean;
}

/**
 * Settings > Workspace members > Invite member, the sheet at ?invite=1
 * (super admins): their
 * name, email and phone, and one level as radio cards (nothing picked at
 * first). A new email gets a login and the set-up email (a code to sign in,
 * a password optional). An email that already has a KOS account comes back
 * as a question first ("Give it Operations access?"), shown beside the
 * button, which now reads Give access and sends it again with `existing`.
 */
export function InviteToTeamSheet() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useQueryState("invite", teamSearchParams.invite);
  const [values, setValues] = useState(EMPTY);
  const [access, setAccess] = useState<TeamAccess | null>(null);
  const [existing, setExisting] = useState<Existing | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const reset = () => {
    setValues(EMPTY);
    setAccess(null);
    setExisting(null);
    setError(null);
    setFieldErrors({});
  };
  const close = () => {
    void setOpen(null);
    reset();
  };

  async function submit() {
    setError(null);
    setFieldErrors({});
    if (!access) {
      setError("Pick what they can open.");
      return;
    }
    setSaving(true);
    const result = await inviteToTeam({
      firstName: values.firstName,
      lastName: values.lastName,
      email: values.email,
      phoneNumber: values.phone.trim() || null,
      access,
      existing: existing !== null,
    });
    setSaving(false);
    if (!result.success || !result.data) {
      setError(result.error ?? "That didn't send.");
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    if (result.data.outcome === "exists") {
      setExisting({
        name: result.data.name,
        email: values.email.trim(),
        signedIn: result.data.signedIn,
      });
      return;
    }
    toast({ title: result.message ?? "Invited" });
    close();
    router.refresh();
  }

  /** One text field: the label over the input, its error under it. */
  const field = (
    key: Key,
    label: string,
    { optional = false, ...props }: React.ComponentProps<typeof Input> & { optional?: boolean } = {}
  ) => {
    const id = `team-invite-${key}`;
    const message = fieldErrors[key === "phone" ? "phoneNumber" : key]?.[0];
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
          onChange={(e) => {
            setValues((v) => ({ ...v, [key]: e.target.value }));
            // A different email is a different person: ask again.
            if (key === "email") setExisting(null);
          }}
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
      open={open === 1}
      onOpenChange={(next) => (next ? void setOpen(1) : close())}
      title="Invite a workspace member"
      description="They get an email to sign in to the admin with a code. No password needed."
      size="lg"
      submitLabel={
        existing ? (
          "Give access"
        ) : (
          <>
            <Send />
            Send invite
          </>
        )
      }
      savingLabel={existing ? "Saving…" : "Sending…"}
      saving={saving}
      error={error}
      notice={
        existing ? (
          <>
            <p>
              {existing.email} already has a KOS account ({existing.name}). Give it{" "}
              {access ? ASSIGNABLE_ROLE_LABELS[access].label : "this"} access?
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {existing.signedIn
                ? "They sign in as they do now."
                : "We'll email them how to sign in."}
            </p>
          </>
        ) : null
      }
      onSubmit={() => void submit()}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {field("firstName", "First name", { required: true, autoFocus: true })}
        {field("lastName", "Last name", { required: true })}
      </div>
      {field("email", "Email", { type: "email", required: true, placeholder: "name@example.com" })}
      {field("phone", "Phone", { type: "tel", optional: true, placeholder: "+1 305 555 0123" })}
      <Field label="What can they open?" required error={fieldErrors.access?.[0]}>
        <TeamAccessChoice
          value={access}
          onChange={(next) => next !== "none" && setAccess(next)}
          options={INVITE_CHOICES}
          disabled={saving}
          required
        />
      </Field>
    </FormSheet>
  );
}
