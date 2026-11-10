import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The top of an open conversation, for the guest and the team alike. From
 * 1024px: the boat's photo, the title (the boat, or the guest for the team)
 * over one grey line (when), and `details` on the right until the rail
 * shows it (xl). On a phone: a round back to the list (`back`), the title
 * centred over its line, and `details`. `glass` draws its rule in the
 * staff panel's hairline, like the panes it sits between.
 */
export function ThreadHeader({
  back,
  image,
  title,
  subtitle,
  details,
  glass = false,
}: {
  back: string;
  image: string | null;
  title: string;
  subtitle: string | null;
  /** The Details (or Trip) chip that opens the sheet; hidden from xl, where the rail shows. */
  details: ReactNode;
  glass?: boolean;
}) {
  return (
    <header
      className={cn(
        "grid shrink-0 grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-2 border-b px-3 py-2 lg:flex lg:h-[72px] lg:gap-3 lg:px-6 lg:py-0",
        glass ? "border-glass-border" : "border-border"
      )}
    >
      <Button asChild variant="secondary" size="icon" className="lg:hidden">
        <Link href={back} aria-label="Back to messages">
          <ArrowLeft strokeWidth={1.75} />
        </Link>
      </Button>
      <BoatPhoto
        src={image}
        alt=""
        sizes="40px"
        className="size-10 shrink-0 rounded-thumb max-lg:hidden"
      />
      <div className="min-w-0 text-center lg:flex-1 lg:text-left">
        <h2 className="truncate text-body font-semibold lg:text-lead">{title}</h2>
        {subtitle ? <p className="truncate text-meta text-muted-foreground">{subtitle}</p> : null}
      </div>
      <div className="flex justify-end xl:hidden">{details}</div>
    </header>
  );
}
