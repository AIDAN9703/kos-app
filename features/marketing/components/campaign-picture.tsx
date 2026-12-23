import Image from "next/image";
import { Mail } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A campaign's picture, or an envelope for an email without one. Decoration: its name is always
 * beside it. `row` is the small one in a list, `band` the wide one across the top of a panel.
 */
export function CampaignPicture({
  url,
  size = "row",
}: {
  url: string | null;
  size?: "row" | "band";
}) {
  const band = size === "band";
  return (
    <span
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden bg-glass-strong",
        band ? "h-36 w-full" : "h-11 w-16 rounded-lg"
      )}
    >
      {url ? (
        <Image
          src={url}
          alt=""
          fill
          // Twice the row's 64px: a wide photo has to fill its height too.
          sizes={band ? "(min-width: 1280px) 24rem, 100vw" : "128px"}
          // Next.js resizes pictures from our own image host only: any other shows as it is.
          unoptimized={!url.startsWith("https://ik.imagekit.io/")}
          className="object-cover"
        />
      ) : (
        <Mail aria-hidden className="size-4 text-muted-foreground" />
      )}
    </span>
  );
}
