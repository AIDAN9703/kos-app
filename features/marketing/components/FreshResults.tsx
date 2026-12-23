"use client";

import { useEffect } from "react";
import { refreshCampaignResults } from "@/features/marketing/marketing.actions";

/**
 * Asks for a sent campaign's latest results when its page opens; the page redraws if there are
 * any. A failure says nothing: the kept numbers still show, and the hourly job asks again.
 */
export function FreshResults({ campaignId }: { campaignId: string }) {
  useEffect(() => {
    void refreshCampaignResults(campaignId).catch(() => null);
  }, [campaignId]);
  return null;
}
