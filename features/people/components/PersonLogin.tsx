"use client";

import { updateUserDetails } from "@/features/users/user.actions";
import type { AdminUserAccount } from "@/features/users/user.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditableField } from "@/shared/components/EditableField";
import type { PersonPageVM } from "../people.types";
import { PersonAccess } from "./PersonAccess";
import { sameLoginEmail } from "./PersonDetails";
import { ReadOnlyRow, VerifiedChip } from "./PersonRows";

const SIGN_IN_LABELS: Record<string, string> = {
  credential: "Email and password",
  google: "Google",
};

/**
 * Their login details: their admin and broker access (its own pencil), the
 * email they sign in with (a guest whose email follows it has it on Details'
 * Email row, with the pencil, so this row only says so; a guest with a relay
 * or stand-in login address keeps this row's pencil), how they sign in, and
 * two-step sign-in for staff. When they joined is in the header; password
 * emails, captain and crew, and deactivating are in the ⋯ menu.
 */
export function PersonLogin({
  person,
  account,
}: {
  person: PersonPageVM;
  account: AdminUserAccount;
}) {
  const save = (values: Record<string, string | null>) => updateUserDetails(account.id, values);
  const isStaff = account.roles.includes("admin") || account.roles.includes("broker");
  const same = sameLoginEmail(person);
  const ownEmail = person.customer !== null && !same;

  return (
    <GlassPanel title="Login details" rows>
      <PersonAccess
        userId={account.id}
        firstName={person.firstName}
        roles={account.roles}
        canEdit={person.can.setRoles}
      />
      {person.emailFollowsLogin ? (
        // Details' Email row is this login's email, with its Verified and its pencil.
        <ReadOnlyRow label="Signs in with">Same as their email</ReadOnlyRow>
      ) : person.customer && person.can.editLogin ? (
        <EditableField
          label="Signs in with"
          fields={[{ key: "email", label: "Email", type: "email", required: true }]}
          values={{ email: account.email }}
          // The same address as Details' Email row (which carries its Verified): said once.
          displayValue={same ? "Same as their email" : undefined}
          aside={same ? null : <VerifiedChip verified={account.emailVerified} />}
          editDescription="Nothing is emailed. It shows Unverified until they confirm it with a code from their account."
          onSave={save}
        />
      ) : ownEmail ? (
        <ReadOnlyRow label="Signs in with">{account.email}</ReadOnlyRow>
      ) : null}
      <ReadOnlyRow label="How they sign in">
        {account.signInMethods.length > 0 ? (
          account.signInMethods.map((m) => SIGN_IN_LABELS[m] ?? m).join(" · ")
        ) : (
          <span className="text-warning">Not set up yet: they haven&apos;t chosen a password</span>
        )}
      </ReadOnlyRow>
      {isStaff ? (
        <ReadOnlyRow label="Two-step sign-in">
          {account.twoFactorEnabled ? "On" : <span className="font-medium text-warning">Off</span>}
        </ReadOnlyRow>
      ) : null}
    </GlassPanel>
  );
}
