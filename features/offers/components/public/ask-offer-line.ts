import { myOfferLine } from "@/features/offers/my-offer.actions";
import type { OfferSiteLine } from "@/features/offers/offer.types";

/**
 * The visitor's line, asked once at a time and kept between pages, in the browser only.
 *
 * - One question at a time: a code that is over is said once and then forgotten on the server, so
 *   a second question (React mounts twice in development) would lose the answer to the first.
 * - The last line that works is shown at once on the next page while it's asked again, so the page
 *   doesn't jump. One about a code that's over isn't kept: it's said on arrival, once.
 */
let last: OfferSiteLine | null = null;
let asking: Promise<OfferSiteLine | null> | null = null;

export const lastOfferLine = (): OfferSiteLine | null => last;

export function askOfferLine(): Promise<OfferSiteLine | null> {
  asking ??= myOfferLine()
    .then((line) => {
      last = line?.works ? line : null;
      return line;
    })
    // Offline, or a new version just went out: no line, and the page is as it was.
    .catch(() => null)
    .finally(() => {
      asking = null;
    });
  return asking;
}
