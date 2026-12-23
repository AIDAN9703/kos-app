"use client";

import { useEffect, useState } from "react";

import { askOfferLine, lastOfferLine } from "./ask-offer-line";
import { OfferLine, type OfferLineLook } from "./OfferLine";

/**
 * The slim line on the boat search, a boat page and sign-up: this visitor's own code, or an offer
 * shown on the website. It asks once the page is up, so a page that is cached stays cached.
 * Nothing at all when there is no line.
 */
export function MyOfferLine({ look }: { look?: OfferLineLook }) {
  const [line, setLine] = useState(lastOfferLine);
  useEffect(() => {
    let here = true;
    void askOfferLine().then((next) => {
      if (here) setLine(next);
    });
    return () => {
      here = false;
    };
  }, []);

  // Always there, so a screen reader says the line when it arrives.
  return (
    <div role="status" className="contents">
      {line ? <OfferLine line={line} look={look} /> : null}
    </div>
  );
}
