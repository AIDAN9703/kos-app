import { WELCOME_SUBJECT, welcomeEmailContent } from "@/features/marketing/domain/welcome-email";
import { renderCampaignEmail } from "@/features/marketing/lib/campaign-email";
import type { Built } from "./guest";
import type { RenderedEmail, TemplateData } from "./index";

/**
 * guest.welcome: the welcome email (rule 14.6). It's marketing, so it looks like a campaign, not
 * like the trip emails: why they got it, the company's address and an Unsubscribe link at its foot.
 */
export function guestWelcome(d: TemplateData["guest.welcome"]): Built<RenderedEmail> {
  const content = welcomeEmailContent(d.offer);
  return {
    email: {
      subject: WELCOME_SUBJECT,
      previewText: content.previewText,
      ...renderCampaignEmail(content, {
        kind: "single",
        mailingAddress: d.mailingAddress,
        firstName: d.firstName,
        unsubscribeUrl: d.unsubscribe.page,
      }),
      oneClickUnsubscribe: d.unsubscribe.oneClick,
    },
    // Email only: a marketing text would need its own agreement (rule 14.1).
    sms: `${WELCOME_SUBJECT}. Pick a boat and a day on kosyachts.com.`,
  };
}
