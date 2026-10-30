"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Undo2, UserRound, Users } from "lucide-react";
import { switchMyOwnerAction } from "@/features/owner-accounts/owner-accounts.actions";
import { OWNER_ROLE_LABELS } from "@/features/owner-accounts/owner-accounts.constants";
import {
  AccountMenu,
  AccountMenuLink,
  type TopNavUser,
} from "@/shared/admin/components/top-nav/AccountMenu";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/shared/components/ui/dropdown-menu";
import { exitOwnerViewAction } from "../owner.actions";
import type { OwnerView } from "../owner.types";

/**
 * The owner portal's account menu (PORTALS 4.1): the portals' AccountMenu
 * with the owner's items in the middle: Team (the Owner role), the owners
 * they can switch between, and the way out: back to their customer account,
 * or, in an admin's "Open as owner", Back to admin, which ends the view.
 */
export function OwnerAccountMenu({ view, user }: { view: OwnerView; user: TopNavUser }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const team = view.role === "OWNER";
  const switching = view.memberships.length > 1;

  return (
    <AccountMenu user={user} portal="owner" busy={pending}>
      {team ? (
        <AccountMenuLink href="/owner/team" icon={Users}>
          Team
        </AccountMenuLink>
      ) : null}
      {team && switching ? <DropdownMenuSeparator /> : null}
      {switching ? (
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Switch owner
        </DropdownMenuLabel>
      ) : null}
      {switching
        ? view.memberships.map((m) => (
            <DropdownMenuItem
              key={m.accountId}
              className="cursor-pointer"
              onSelect={() =>
                start(async () => {
                  if (m.accountId === view.accountId) return;
                  await switchMyOwnerAction(m.accountId);
                  router.push("/owner");
                  router.refresh();
                })
              }
            >
              <Check aria-hidden className={m.accountId === view.accountId ? "" : "opacity-0"} />
              <span className="min-w-0 flex-1 truncate">{m.accountName}</span>
              <span className="text-xs text-muted-foreground">
                {OWNER_ROLE_LABELS[m.role].label}
              </span>
            </DropdownMenuItem>
          ))
        : null}
      {switching ? <DropdownMenuSeparator /> : null}
      {view.viewOnly ? (
        <DropdownMenuItem
          className="cursor-pointer"
          onSelect={() => start(() => exitOwnerViewAction())}
        >
          {/* Not Sign out's door: this ends the read-only view and goes back. */}
          <Undo2 />
          Back to admin
        </DropdownMenuItem>
      ) : (
        <AccountMenuLink href="/profile" icon={UserRound}>
          Your profile
        </AccountMenuLink>
      )}
    </AccountMenu>
  );
}
