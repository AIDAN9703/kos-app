import type { OfferSiteLine } from "@/features/offers/offer.types";
import { cn } from "@/shared/lib/utils/general-utils";

const LOOKS = {
  /** Across the page, right under the header. */
  band: "bg-secondary px-4 py-2.5",
  /** Over the sign-up page's photo, as wide as its form. */
  card: "mb-4 rounded-card bg-background/90 px-4 py-3 shadow-sm",
} as const;

export type OfferLineLook = keyof typeof LOOKS;

/**
 * The slim line: "HOLIDAY: 10% off your charter. Book by Jan 4.", or why the visitor's own code
 * doesn't work ("That code ended on Jan 4."). The booking page draws it on the server; every
 * other page asks for it once it's up (MyOfferLine).
 */
export function OfferLine({ line, look = "band" }: { line: OfferSiteLine; look?: OfferLineLook }) {
  const named = line.works && line.text.startsWith(line.code);
  return (
    <p className={cn("text-center text-meta text-foreground", LOOKS[look])}>
      {named ? (
        <>
          <span className="font-semibold">{line.code}</span>
          {line.text.slice(line.code.length)}
        </>
      ) : (
        line.text
      )}
    </p>
  );
}
