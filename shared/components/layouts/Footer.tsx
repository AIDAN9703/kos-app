import Link from "next/link";
import Image from "next/image";
import { Instagram } from "lucide-react";
import { FaYoutube, FaTiktok } from "react-icons/fa";
import { navigationData } from "@/shared/lib/constants/navigation-data";
import { CookieSettingsButton } from "@/shared/components/CookieSettingsButton";

/* "Top locations" is derived from the same navigationData the header uses,
   so a new destination added there shows up in the footer for free. */
const topLocations =
  navigationData.main
    .find((i) => i.label === "Explore")
    ?.sections?.find((s) => s.title === "Locations")?.items ?? [];

/** How many destinations the footer lists. */
const LOCATIONS_SHOWN = 8;

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: "Company",
    links: [
      { label: "About us", href: "/about-us" },
      { label: "KOS Yacht Club", href: "/kos-yacht-club" },
      { label: "Careers", href: "/careers" },
      { label: "News & blog", href: "/news" },
      { label: "FAQ", href: "/faq" },
      { label: "Store", href: "https://kosyachts.myshopify.com/" },
    ],
  },
  {
    title: "Charters",
    links: [
      { label: "Search boats", href: "/boats/search" },
      { label: "All experiences", href: "/experiences" },
      { label: "Sandbar days", href: "/experiences/sand-bar" },
      { label: "Watersports", href: "/experiences/watersports" },
      { label: "Fishing charters", href: "/experiences/fishing" },
      { label: "Special events", href: "/experiences/special-events" },
      { label: "Term charters", href: "/experiences/term-charters" },
    ],
  },
  {
    title: "Owners",
    links: [
      { label: "List your boat", href: "/list-your-boat" },
      { label: "Charter management", href: "/services/charter-management" },
      { label: "Yacht management", href: "/services/yacht-management" },
      { label: "Dock management", href: "/services/dock-management" },
      { label: "Sales & purchase", href: "/services/sales" },
    ],
  },
  {
    title: "Top locations",
    links: topLocations.slice(0, LOCATIONS_SHOWN).map((l) => ({ label: l.label, href: l.href })),
  },
];

const LEGAL_LINKS = [
  { label: "Privacy policy", href: "/privacy" },
  { label: "Terms of service", href: "/terms-of-service" },
  { label: "Cancellation policy", href: "/cancellation-policy" },
  { label: "Cookies", href: "/cookies" },
];

const SOCIALS = [
  { href: "https://instagram.com/kosyachts", label: "Instagram", icon: Instagram },
  { href: "https://www.tiktok.com/@kosyachts", label: "TikTok", icon: FaTiktok },
  { href: "https://www.youtube.com/@Kosyachts", label: "YouTube", icon: FaYoutube },
];

/* The footer's three kinds of text: a column's heading, a link, and the small print. */
const heading = "text-xs font-bold tracking-[0.14em] text-primary uppercase";
const link = "text-sm text-primary/85 transition-colors hover:text-primary hover:underline";
const smallPrint = "text-xs text-slate-500 transition-colors hover:text-primary";

/**
 * The site's footer: four columns of links and a "Connect with us" column,
 * all in the page's navy on white with room between the lines, then one
 * quiet row of small print.
 */
export default function Footer() {
  return (
    <footer className="border-t border-gray-200 bg-white">
      <div className="mx-auto max-w-[1200px] px-4 pt-14 pb-8 sm:px-8 lg:pt-20 lg:pb-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-12 sm:grid-cols-3 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.3fr)] lg:gap-x-8">
          {COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h3 className={heading}>{column.title}</h3>
              <ul className="mt-5 space-y-3.5">
                {column.links.map((item) => {
                  const external = item.href.startsWith("http");
                  return (
                    <li key={`${item.label}-${item.href}`}>
                      <Link
                        href={item.href}
                        target={external ? "_blank" : undefined}
                        rel={external ? "noopener noreferrer" : undefined}
                        className={link}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ))}

          <div className="col-span-2 sm:col-span-1">
            <h3 className={heading}>Connect with us</h3>
            <ul className="mt-5 flex gap-2.5">
              {SOCIALS.map((social) => (
                <li key={social.label}>
                  <a
                    href={social.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={social.label}
                    className="flex size-10 items-center justify-center rounded-full bg-primary/[0.07] text-primary transition-colors hover:bg-primary hover:text-white"
                  >
                    <social.icon className="size-[18px]" />
                  </a>
                </li>
              ))}
            </ul>
            <ul className="mt-7 space-y-3.5">
              <li>
                <a href="tel:+13055218877" className={link}>
                  (305) 521-8877
                </a>
              </li>
              <li>
                <a href="mailto:contact@kosyachts.com" className={link}>
                  contact@kosyachts.com
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Small print: who we are on the left, the legal links on the right. */}
        <div className="mt-14 flex flex-col gap-6 border-t border-gray-200 pt-7 lg:mt-20 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5">
            <Link href="/" aria-label="KOS Yachts, home" className="shrink-0 rounded-full">
              <Image
                src="/icons/transparent-logo.png"
                alt=""
                width={40}
                height={40}
                className="size-10 rounded-full"
              />
            </Link>
            <p className="text-xs leading-5 text-slate-500">
              &copy; {new Date().getFullYear()} Kings of the Sea Management LLC. All rights
              reserved. <br className="hidden sm:block" />
              Miami, Florida
            </p>
          </div>
          <ul className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {LEGAL_LINKS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={smallPrint}>
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <CookieSettingsButton className={smallPrint} />
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
