"use client";

import { updateUserDetails } from "@/features/users/user.actions";
import type { AdminUserAccount } from "@/features/users/user.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditableField } from "@/shared/components/EditableField";
import type { PersonPageVM } from "../people.types";
import { PersonAccess } from "./PersonAccess";
import { sameLoginEmail } from "./PersonDetails";
import { OwnEmailNote, ReadOnlyRow, VerifiedChip, VerifiedValue } from "./PersonRows";

const SIGN_IN_LABELS: Record<string, string> = {
  credential: "Email and password",
  google: "Google",
};

/** A login with no password or Google that has signed in: by a code to its confirmed email or phone. */
function codeOnly(account: AdminUserAccount): string {
  if (account.emailVerified && account.phoneVerified) return "Code by email or text";
  return account.phoneVerified ? "Code by text" : "Code by email";
}

/**
 * Their login details: their access (their workspace level, which
 * Settings > Workspace members changes, or Broker, with its own pencil for
 * a super admin), the email they sign in with (a guest whose
 * email follows it has it on Details' Email row, with the pencil, so this row
 * only says so; a guest with a relay or stand-in login address keeps this
 * row's pencil; your own never has one, and says where to change it), and
 * how they sign in ("Not signed in yet" for a login an admin made that
 * hasn't, sign-in-state.ts). When they joined is in the
 * header; password emails, captain and crew, and deactivating are in the ⋯
 * menu. Nothing for someone with no login.
 */
export function PersonLogin({ person }: { person: PersonPageVM }) {
  const account = person.account;
  if (!account) return null;
  const save = (values: Record<string, string | null>) => updateUserDetails(account.id, values);
  const same = sameLoginEmail(person);
  const ownEmail = person.customer !== null && !same;

  return (
    <GlassPanel title="Login details" rows>
      <PersonAccess
        userId={account.id}
        firstName={person.firstName}
        roles={account.roles}
        deactivated={account.deactivated}
        canEdit={person.can.setRoles}
      />
      {person.emailFollowsLogin ? (
        // Details' Email row is this login's email, with its Verified and its pencil.
        <ReadOnlyRow label="Signs in with">Same as their email</ReadOnlyRow>
      ) : person.customer && person.can.editLoginEmail ? (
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
        <ReadOnlyRow label="Signs in with">
          <VerifiedValue value={account.email} verified={account.emailVerified} />
          {person.can.isSelf ? <OwnEmailNote /> : null}
        </ReadOnlyRow>
      ) : null}
      <ReadOnlyRow label="How they sign in">
        {account.signInMethods.length > 0 ? (
          account.signInMethods.map((m) => SIGN_IN_LABELS[m] ?? m).join(" · ")
        ) : account.signInState === "never" ? (
          <span className="text-warning">Not signed in yet</span>
        ) : (
          codeOnly(account)
        )}
      </ReadOnlyRow>
    </GlassPanel>
  );
}
