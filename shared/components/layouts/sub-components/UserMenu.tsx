"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { HelpCircle, LogOut, Settings } from "lucide-react";
import { UnreadCount } from "@/features/chat/components/ChatRoot";
import { Avatar, AvatarImage } from "@/shared/components/ui/avatar";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { signOutAndGoHome } from "@/shared/lib/auth/auth-client";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import {
  AREA_LINKS,
  areasFor,
  NavigationData,
  PROFILE_MESSAGES_HREF,
} from "@/shared/lib/constants/navigation-data";
import { DefaultUserAvatarFallback } from "@/shared/components/ui/default-user-avatar";

interface UserMenuProps {
  user: SessionUser | undefined | null;
  navigationData: Pick<NavigationData, "user">;
}

const ITEM =
  "cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-slate-700 focus:bg-slate-100 focus:text-primary";

function MenuLink({
  href,
  icon: Icon,
  label,
  count,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  /** After the label: Messages' unread count. */
  count?: ReactNode;
}) {
  return (
    <DropdownMenuItem asChild className={ITEM}>
      <Link href={href}>
        <Icon aria-hidden className="size-4 text-slate-500" />
        {label}
        {count ? <span className="ml-auto">{count}</span> : null}
      </Link>
    </DropdownMenuItem>
  );
}

/**
 * The avatar, and the menu it opens. Inside the profile, whose layout holds
 * the guest's messages (ChatRoot), the avatar and Messages carry the unread
 * count; elsewhere on the site they show none.
 */

export default function UserMenu({ user, navigationData }: UserMenuProps) {
  if (user) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="relative h-11 w-11 rounded-full p-0">
            {/* Text, not an aria-label, which would hide the count's words ("User menu, 3 unread"). */}
            <span className="sr-only">User menu</span>
            <Avatar className="h-11 w-11">
              <AvatarImage src={user.profileImage || ""} alt="User profile image" />
              <DefaultUserAvatarFallback size="md" />
            </Avatar>
            <UnreadCount corner />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          className="w-60 rounded-xl border-slate-200 bg-white p-1.5 shadow-lg"
        >
          <DropdownMenuLabel className="px-2.5 py-2 font-normal">
            <p className="truncate text-sm font-semibold text-primary">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="bg-slate-200" />

          {navigationData.user.map((item) =>
            item.icon ? (
              <MenuLink
                key={item.href}
                href={item.href}
                icon={item.icon}
                label={item.label}
                count={item.href === PROFILE_MESSAGES_HREF ? <UnreadCount /> : undefined}
              />
            ) : null
          )}

          <DropdownMenuSeparator className="bg-slate-200" />

          {/* Their places in the one order: Admin, Broker portal, Owner portal, Captain dashboard. */}
          {areasFor(user).map((key) => (
            <MenuLink key={key} {...AREA_LINKS[key]} />
          ))}
          <MenuLink href="/profile/settings" icon={Settings} label="Account settings" />
          <MenuLink href="/faq" icon={HelpCircle} label="Help Center" />

          <DropdownMenuSeparator className="bg-slate-200" />

          <DropdownMenuItem className={ITEM} onSelect={() => signOutAndGoHome()}>
            <LogOut aria-hidden className="size-4 text-slate-500" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  // Signed out: flat text link, styled to match the main nav items.
  return (
    <Link
      href="/sign-in"
      className="text-sm font-semibold text-primary transition-colors hover:opacity-80 sm:text-base"
    >
      Sign In
    </Link>
  );
}
