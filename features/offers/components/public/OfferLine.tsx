import type { OfferSiteLine } from "@/features/offers/offer.types";

/**
 * The slim line: "HOLIDAY: 10% off your charter. Book by Jan 4.", or why the visitor's own code
 * doesn't work ("That code ended on Jan 4."). The booking page draws it on the server; every
 * other page asks for it once it's up (MyOfferLine). A band across the page, right under the
 * header.
 */
export function OfferLine({ line }: { line: OfferSiteLine }) {
  const named = line.works && line.text.startsWith(line.code);
  return (
    <p className="bg-secondary px-4 py-2.5 text-center text-meta text-foreground">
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
