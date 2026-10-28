"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, LogOut, Users } from "lucide-react";
import { switchMyOwnerAction } from "@/features/owner-accounts/owner-accounts.actions";
import { OWNER_ROLE_LABELS } from "@/features/owner-accounts/owner-accounts.constants";
import { Avatar, AvatarImage } from "@/shared/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { DefaultUserAvatarFallback } from "@/shared/lib/utils/user-utils";
import { exitOwnerViewAction } from "../owner.actions";
import type { OwnerView } from "../owner.types";

/**
 * The owner portal's account menu (PORTALS 4.1): who's signed in, Team (the
 * Owner role), the owners they can switch between, and Exit back to their
 * customer account.
 */
export function OwnerAccountMenu({
  view,
  user,
}: {
  view: OwnerView;
  user: { name: string; email: string; image: string | null };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account"
          disabled={pending}
          className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="size-10 ring-1 ring-glass-border">
            <AvatarImage src={user.image || undefined} alt={user.name} />
            <DefaultUserAvatarFallback size="sm" />
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10} className="w-64 rounded-xl">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {view.role === "OWNER" ? (
          <DropdownMenuItem asChild className="cursor-pointer gap-2">
            <Link href="/owner/team">
              <Users className="size-4" />
              Team
            </Link>
          </DropdownMenuItem>
        ) : null}
        {view.memberships.length > 1 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
              Switch owner
            </DropdownMenuLabel>
            {view.memberships.map((m) => (
              <DropdownMenuItem
                key={m.accountId}
                className="cursor-pointer gap-2"
                onSelect={() =>
                  start(async () => {
                    if (m.accountId === view.accountId) return;
                    await switchMyOwnerAction(m.accountId);
                    router.push("/owner");
                    router.refresh();
                  })
                }
              >
                <Check
                  aria-hidden
                  className={m.accountId === view.accountId ? "size-4" : "size-4 opacity-0"}
                />
                <span className="min-w-0 flex-1 truncate">{m.accountName}</span>
                <span className="text-xs text-muted-foreground">
                  {OWNER_ROLE_LABELS[m.role].label}
                </span>
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        <DropdownMenuSeparator />
        {view.viewOnly ? (
          // "Open as owner": Exit ends the read-only view and goes back to the owner face.
          <DropdownMenuItem
            className="cursor-pointer gap-2"
            onSelect={() => start(() => exitOwnerViewAction())}
          >
            <LogOut className="size-4" />
            Back to admin
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild className="cursor-pointer gap-2">
            <Link href="/profile">
              <LogOut className="size-4" />
              Exit
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
