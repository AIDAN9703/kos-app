"use server";

import * as data from "@/features/offers/my-offer.data";
import type { OfferSiteLine } from "@/features/offers/offer.types";

/**
 * The website's slim line for this visitor, asked by a small client component after the page is
 * up, so pages that are cached stay cached. Null for none, and when it couldn't be read: a line
 * that fails never gets in the way of the page.
 */
export async function myOfferLine(): Promise<OfferSiteLine | null> {
  try {
    return await data.takeMyOfferLine();
  } catch (error) {
    console.error("Couldn't read the visitor's offer", error);
    return null;
  }
}
