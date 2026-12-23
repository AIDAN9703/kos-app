import { db } from "@/database/client";
import { offerForEmail, toCampaignOffer } from "@/features/marketing/domain/campaign-offer";
import { welcomeOfferProblem } from "@/features/marketing/domain/welcome-email";
import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import { marketingIsProduction } from "@/features/marketing/marketing.config";
import { getWelcomeSettings, peopleToWelcome } from "@/features/marketing/queries/welcome.reads";
import { unsubscribeLinks } from "@/features/marketing/unsubscribe-link";
import { sendMessage } from "@/features/messaging/send";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { greetingName, isStandInName } from "@/shared/domain/contact";
import type { JobResult } from "../job.types";
import { dedupeKeys } from "./dedupe-keys";
import { forEachItem, JobTally } from "./tally";

/** People a run writes to, so a flood of sign-ups never holds up the rest of the tick. The next run goes on. */
const BATCH = 50;

/** The offer as the email shows it, or null when none is picked or its code wouldn't work today. */
async function workingOffer(offerId: string | null, now: Date): Promise<CampaignEmailOffer | null> {
  const found = offerId === null ? null : await getOfferSummary(db, offerId, now);
  if (!found) return null;
  const offer = toCampaignOffer(found);
  return welcomeOfferProblem(offer, now) ? null : offerForEmail(offer, now);
}

/**
 * guest.welcome (rule 14.6), an hour after someone signs up, once ever per person
 * (peopleToWelcome says who). Nothing goes out while it's off or the company has no mailing
 * address, and off the live site only test addresses get it, as with campaigns.
 */
export async function welcomeEmails(now: Date): Promise<JobResult> {
  const tally = new JobTally("welcome-email", ["candidates", "notDue"]);
  const { onAt, offerId, mailingAddress } = await getWelcomeSettings(db);
  if (!onAt || !mailingAddress?.trim()) return tally.result();

  const offer = await workingOffer(offerId, now);
  const rule = { now, testAddressesOnly: !marketingIsProduction() };
  const people = await peopleToWelcome(db, { ...rule, limit: BATCH });
  tally.add("candidates", people.length);

  await forEachItem(
    people,
    tally,
    (p) => `customer ${p.customerId}`,
    async ({ customerId }) => {
      // Asked again right before: since the list was read they may have unsubscribed or started
      // booking, or it was turned off.
      const [person] = await peopleToWelcome(db, { ...rule, limit: 1, customerId });
      if (!person) {
        tally.add("notDue");
        return;
      }
      const { email, name } = person;
      tally.sent(
        await sendMessage({
          dedupeKey: dedupeKeys.welcome(customerId),
          channel: "EMAIL",
          template: "guest.welcome",
          data: {
            firstName: isStandInName(name, email) ? "there" : greetingName(name),
            offer,
            mailingAddress,
            unsubscribe: unsubscribeLinks(customerId),
          },
          to: { address: email, name },
          audience: "guest",
          links: { customerId },
          requireConsent: "marketing",
        })
      );
    }
  );
  return tally.result();
}
