import { format } from "date-fns";
import { displayName } from "@/shared/lib/auth/session-user";
import type { AccountUser } from "../profile.types";
import { Chip } from "./Chip";
import { Monogram } from "./Monogram";

export interface ProfileRoles {
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isBroker: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isCrew: boolean;
}

interface ProfileIdentityProps {
  account: AccountUser;
  roles: ProfileRoles;
}

/** Who's signed in, at the top of the desktop rail: photo or initials, name, tenure, roles. */
export function ProfileIdentity({ account, roles }: ProfileIdentityProps) {
  const name = displayName(account.firstName, account.lastName, account.email);
  const roleChips = [
    roles.isOwner && "Owner",
    roles.isBroker && "Broker",
    roles.isCaptain && "Captain",
    roles.isCrew && "Crew",
    roles.isAdmin && (roles.isSuperAdmin ? "Super admin" : "Admin"),
  ].filter((chip): chip is string => Boolean(chip));

  return (
    <div className="px-3">
      <div className="flex items-center gap-3">
        <Monogram name={name} src={account.profileImage} size={48} />
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-primary">{name}</p>
          <p className="text-[13px] text-slate-500">
            Member since {format(account.createdAt, "MMMM yyyy")}
          </p>
        </div>
      </div>
      {roleChips.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {roleChips.map((chip) => (
            <li key={chip}>
              <Chip tone="accent">{chip}</Chip>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
