import type { CampaignFields } from "@/features/marketing/marketing.types";

/**
 * What "What do you want to send?" can start a campaign with. The words are the team's to change:
 * what only they know is a gap, "[add the boat's name]", and a campaign can't go out while one is
 * left (campaignProblem). Pure.
 */
export const CAMPAIGN_STARTERS = ["HOLIDAY", "NEW_BOAT", "BLANK"] as const;
export type CampaignStarter = (typeof CAMPAIGN_STARTERS)[number];

/** A new draft's fields; the ones a starter leaves out are empty, as in a blank campaign. */
export const STARTERS: Record<CampaignStarter, Partial<CampaignFields> & { name: string }> = {
  // No button and no word of the code: the email adds both from the offer picked for it.
  HOLIDAY: {
    name: "Holiday offer",
    subject: "Your holiday charter with KOS Yachts",
    previewText: "Pick a boat, pick a day, and come out on the water.",
    heading: "Happy holidays from KOS Yachts",
    body: "Hi {{first_name}}, the year is almost over, and we'd love to have you out on the water.\n\nPick a boat, pick a day, and we'll take care of the rest.",
  },
  NEW_BOAT: {
    name: "New boat",
    subject: "Meet [add the boat's name]",
    heading: "New to the fleet",
    body: "Hi {{first_name}}, [add the boat's name] is ready to book. She takes up to [add a number] guests.",
    buttonLabel: "See this boat",
  },
  BLANK: { name: "" },
};
