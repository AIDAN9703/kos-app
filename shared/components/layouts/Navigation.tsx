"use client";

import { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useSession } from "@/shared/lib/auth/auth-client";

import MobileNavigation from "./sub-components/MobileNavigation";
import DesktopNavigation from "./sub-components/DesktopNavigation";
import UserMenu from "./sub-components/UserMenu";
import SearchBar from "./sub-components/SearchBar";
import type { Place } from "@/features/search/lib/places";
import { menuWithPlaces, navigationData } from "@/shared/lib/constants/navigation-data";

/** `places`: where there are live boats (getPlaces), for the menu's Locations. */
const Navigation = ({ places }: { places: Place[] }) => {
  const menu = { main: menuWithPlaces(places) };
  const { data: session } = useSession();
  const pathname = usePathname();
  const user = session?.user;
  const isHome = pathname === "/";
  const showNavSearch = !isHome;
  // The account area gives the phone's first screen to the guest's own trips, not a search.
  const showPhoneSearch = showNavSearch && !pathname.startsWith("/profile");

  return (
    // On home the navbar scrolls away so the hero search can dock into a
    // logo+search bar (Boatsetter pattern), and it has no line under it: the
    // hero's photo sits flush against it. Everywhere else it stays sticky.
    <header
      className={`${isHome ? "relative" : "sticky top-0 border-b border-gray-200"} z-50 bg-white`}
    >
      <div className="mx-auto px-4 sm:px-6 lg:px-8">
        <nav
          className="flex min-h-14 items-center justify-between gap-3 py-1.5 sm:min-h-[var(--header-h)] sm:py-2"
          role="navigation"
          aria-label="Main navigation"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
            <MobileNavigation navigationData={menu} user={user} />

            <Link
              href="/"
              className="shrink-0 rounded-full hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              aria-label="Home"
            >
              <Image
                src="/icons/transparent-logo.png"
                alt="Logo"
                width={48}
                height={48}
                className="h-10 w-10 rounded-full sm:h-12 sm:w-12"
                priority
              />
            </Link>

            {showNavSearch ? (
              <div className="hidden min-w-0 flex-1 md:block md:max-w-lg lg:max-w-xl">
                <Suspense fallback={<div className="h-12 w-full" />}>
                  <SearchBar size="bar" />
                </Suspense>
              </div>
            ) : null}
          </div>

          <div className="hidden shrink-0 items-center gap-7 lg:flex">
            <DesktopNavigation navigationData={menu} />
            <UserMenu user={user} navigationData={navigationData} />
          </div>

          <div className="flex shrink-0 items-center gap-4 lg:hidden">
            <UserMenu user={user} navigationData={navigationData} />
          </div>
        </nav>

        {showPhoneSearch ? (
          <div className="pb-3 md:hidden">
            <Suspense fallback={<div className="h-12 w-full" />}>
              <SearchBar size="bar" />
            </Suspense>
          </div>
        ) : null}
      </div>
    </header>
  );
};

export default Navigation;
