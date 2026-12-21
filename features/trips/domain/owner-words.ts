import { scrubAmounts } from "@/features/messaging/alert-figures";

/**
 * An owner's own words (their yes, their no, a problem they reported, or the
 * note staff typed for them with Answer for the owner) as a viewer without
 * KOS's economics reads them (BUSINESS-RULES 13.7): any dollar figure reads
 * "an amount", and a no for the price not at all, because what an owner
 * wants to be paid is owner pay. With the economics, as they are. The trip
 * page's owner line and every timeline share it, so the two never disagree.
 * Pure.
 */
export function ownerWordsFor(
  text: string | null,
  p: { economics: boolean; declinedForPrice: boolean }
): string | null {
  if (text === null || p.economics) return text;
  if (p.declinedForPrice) return null;
  return scrubAmounts(text);
}
