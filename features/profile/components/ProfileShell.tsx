import type { ReactNode } from "react";
import type { AccountUser } from "../profile.types";
import { ProfileFooter } from "./ProfileFooter";
import { ProfileFrame } from "./ProfileFrame";
import { ProfileIdentity, type ProfileRoles } from "./ProfileIdentity";

interface ProfileShellProps {
  account: AccountUser;
  roles: ProfileRoles;
  children: ReactNode;
}

/**
 * The profile section around every page: who's signed in and the section's
 * navigation (placed by ProfileFrame, which knows the path), the page in
 * <main>, and the slim footer.
 */
export function ProfileShell({ account, roles, children }: ProfileShellProps) {
  return (
    <ProfileFrame
      roles={roles}
      identity={<ProfileIdentity account={account} roles={roles} />}
      footer={<ProfileFooter />}
    >
      {children}
    </ProfileFrame>
  );
}
