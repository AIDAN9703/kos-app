"use client";

import Link from "next/link";
import { ArrowLeftRight, Globe, LogOut, ShieldCheck } from "lucide-react";
import { Avatar, AvatarImage } from "@/shared/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { signOutAndGoHome } from "@/shared/lib/auth/auth-client";
import { PORTAL_LINKS, type PortalKey } from "@/shared/lib/constants/navigation-data";
import { DefaultUserAvatarFallback } from "@/shared/lib/utils/user-utils";

export interface TopNavUser {
  name: string;
  email: string;
  image: string | null;
  /** The portals they may open (portalsFor); two or more show the switcher. */
  portals?: PortalKey[];
}

/**
 * The avatar: who's signed in, their other portals (under the same names as
 * the title's switcher, PORTAL_LINKS), the public website, two-factor
 * sign-in (the admin area: where an admin sets it up before it's required),
 * and sign out.
 */
export function AccountMenu({
  user,
  portal,
  showTwoFactor = false,
}: {
  user: TopNavUser;
  /** The portal this menu sits in, left out of the switch list. */
  portal?: PortalKey;
  showTwoFactor?: boolean;
}) {
  const others = (user.portals ?? []).filter((key) => key !== portal);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account"
          className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="size-10 ring-1 ring-glass-border">
            <AvatarImage src={user.image || undefined} alt={user.name} />
            <DefaultUserAvatarFallback size="sm" />
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10} className="w-60 rounded-xl">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {others.map((key) => (
          <DropdownMenuItem key={key} asChild className="cursor-pointer gap-2">
            <Link href={PORTAL_LINKS[key].href}>
              <ArrowLeftRight className="size-4" />
              Switch to {PORTAL_LINKS[key].label}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem asChild className="cursor-pointer gap-2">
          <Link href="/">
            <Globe className="size-4" />
            View the website
          </Link>
        </DropdownMenuItem>
        {showTwoFactor ? (
          <DropdownMenuItem asChild className="cursor-pointer gap-2">
            <Link href="/admin/two-factor">
              <ShieldCheck className="size-4" />
              Two-factor sign-in
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          className="cursor-pointer gap-2 text-destructive focus:text-destructive"
          onSelect={() => void signOutAndGoHome()}
        >
          <LogOut className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
