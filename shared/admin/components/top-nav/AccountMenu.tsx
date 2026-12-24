"use client";

import { Children, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, Globe, LogOut, UserRound, type LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { signOutAndGoHome } from "@/shared/lib/auth/auth-client";
import {
  AREA_LINKS,
  PORTAL_LINKS,
  profileAreasFor,
  type PortalKey,
} from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";
import { initials } from "@/shared/lib/utils/people-display";

export interface TopNavUser {
  name: string;
  email: string;
  image: string | null;
  /** The portals they may open (portalsFor); two or more show the switcher. */
  portals?: PortalKey[];
  /** A broker who adds clients: the broker portal shows their Clients pill (brokerNavItems). */
  showsClients?: boolean;
  /** A captain: the menu links their captain dashboard, after their portals. */
  isCaptain?: boolean;
  /** Crew who aren't captains: the menu links their crew page, after their portals. */
  isCrew?: boolean;
}

/** A link among a portal's own items in the account menu. */
export function AccountMenuLink({
  href,
  icon: Icon,
  className,
  children,
}: {
  href: string;
  icon: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenuItem asChild className={cn("cursor-pointer", className)}>
      <Link href={href}>
        <Icon />
        {children}
      </Link>
    </DropdownMenuItem>
  );
}

/** The person's own profile (trips, settings): every portal's menu has it but "Open as owner". */
export function YourProfileLink() {
  return (
    <AccountMenuLink href="/profile" icon={UserRound}>
      Your profile
    </AccountMenuLink>
  );
}

/**
 * The avatar, the same menu in every portal: who's signed in; the portal's
 * own items (`children`: Your profile, and the owner's Team, owner switch
 * and way out); the person's other portals, under the names the title's
 * switcher uses (PORTAL_LINKS), then their captain dashboard or crew page,
 * in the one order (areasFor); the public website; and sign out.
 */
export function AccountMenu({
  user,
  portal,
  busy = false,
  children,
}: {
  user: TopNavUser;
  /** The portal this menu sits in, left out of the switch list. */
  portal: PortalKey;
  /** While a portal item works (switching owners): the avatar is disabled. */
  busy?: boolean;
  children?: ReactNode;
}) {
  const others = (user.portals ?? []).filter((key) => key !== portal);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account"
          disabled={busy}
          className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="size-10 ring-1 ring-glass-border">
            <AvatarImage src={user.image || undefined} alt={user.name} />
            {/* Their initials on the bar's glass, as the Directory rows draw a person with no photo. */}
            <AvatarFallback className="bg-glass-inset text-[13px] font-semibold text-foreground/85">
              {initials(user.name)}
            </AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10} className="w-64">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {Children.toArray(children).length > 0 ? (
          <>
            {children}
            <DropdownMenuSeparator />
          </>
        ) : null}
        {others.map((key) => (
          <AccountMenuLink key={key} href={PORTAL_LINKS[key].href} icon={ArrowLeftRight}>
            Switch to {PORTAL_LINKS[key].label}
          </AccountMenuLink>
        ))}
        {profileAreasFor({ isCaptain: !!user.isCaptain, isCrew: !!user.isCrew }).map((key) => (
          <AccountMenuLink key={key} href={AREA_LINKS[key].href} icon={AREA_LINKS[key].icon}>
            {AREA_LINKS[key].label}
          </AccountMenuLink>
        ))}
        <AccountMenuLink href="/" icon={Globe}>
          View the website
        </AccountMenuLink>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="cursor-pointer text-destructive focus:text-destructive"
          onSelect={() => void signOutAndGoHome()}
        >
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
