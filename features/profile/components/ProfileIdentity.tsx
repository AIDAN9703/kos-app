import { displayName } from "@/shared/lib/auth/session-user";
import type { AccountUser } from "../profile.types";
import { Chip } from "./Chip";
import { Monogram } from "./Monogram";

export interface ProfileRoles {
  /** Opens the admin portal (portal:admin): the rail's Admin link. */
  isStaff: boolean;
  /** The Admin or Super admin chip: a label. */
  isAdmin: boolean;
  isSuperAdmin: boolean;
  /** "Operations", "Finance" or "Marketing": their staff role's chip (departmentLabel). */
  department?: string | null;
  isBroker: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isCrew: boolean;
}

interface ProfileIdentityProps {
  account: AccountUser;
  roles: ProfileRoles;
}

/** Who's signed in, at the top of the desktop rail: photo or initials, the name, the email they sign in with, and their roles. */
export function ProfileIdentity({ account, roles }: ProfileIdentityProps) {
  const name = displayName(account.firstName, account.lastName, account.email);
  const roleChips = [
    roles.isOwner && "Owner",
    roles.isBroker && "Broker",
    roles.isCaptain && "Captain",
    roles.isCrew && "Crew",
    roles.isAdmin && (roles.isSuperAdmin ? "Super admin" : "Admin"),
    roles.department,
  ].filter((chip): chip is string => Boolean(chip));

  return (
    <div className="px-3">
      <div className="flex items-center gap-3">
        <Monogram name={name} src={account.profileImage} />
        <div className="min-w-0">
          <p className="truncate text-body font-semibold">{name}</p>
          {name === account.email ? null : (
            <p className="truncate text-meta text-muted-foreground">{account.email}</p>
          )}
        </div>
      </div>
      {roleChips.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {roleChips.map((chip) => (
            <li key={chip}>
              <Chip tone="neutral">{chip}</Chip>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
