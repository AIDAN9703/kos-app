import Image from "next/image";
import Link from "next/link";
import { PORTAL_LINKS, type PortalKey } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The crest at the left of the top bar. The staff portals (dark) use the
 * badge on its white disc; the owner portal (light) uses the site header's
 * navy crest, so owners see the website's logo. With `href` it links home.
 */
export function PortalLogo({
  portal,
  href,
  className,
}: {
  portal: PortalKey;
  href?: string;
  className?: string;
}) {
  const image =
    portal === "owner" ? (
      <Image
        src="/icons/transparent-logo.png"
        alt="KOS Yachts"
        width={40}
        height={40}
        priority
        className="filter-blue size-10 shrink-0 rounded-full object-contain"
      />
    ) : (
      <Image
        src="/icons/logo.png"
        alt="KOS Yachts"
        width={40}
        height={40}
        priority
        className="size-10 shrink-0 object-contain"
      />
    );
  if (!href) return <span className={cn("block shrink-0", className)}>{image}</span>;
  return (
    <Link
      href={href}
      aria-label={`${PORTAL_LINKS[portal].label} home`}
      className={cn(
        "shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      {image}
    </Link>
  );
}
