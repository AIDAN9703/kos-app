import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import { sendMessage, sendNow } from "@/features/messaging/send";
import { normalizePhone } from "@/shared/domain/contact";
import { requireActorCan, systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import { offerTextsAreSetUp } from "@/shared/lib/services/twilio.service";
import { runUseCase } from "@/shared/lib/use-case";
import { offerForEmail, offerSendProblem } from "./domain/campaign-offer";
import {
  campaignText,
  inTextHours,
  textClosesAt,
  TEXTS_NOT_SET_UP,
  textProblem,
  textValidSeconds,
} from "./domain/campaign-text";
import { marketingIsProduction } from "./marketing.config";
import type { Campaign } from "./marketing.types";
import {
  campaignsToText,
  campaignTextKey,
  isTextOpen,
  nextToText,
  peopleToConfirm,
  textsOnKey,
} from "./queries/campaign-texts.reads";
import { getCampaign } from "./queries/campaigns.reads";
import { getBroadcastState } from "./resend-marketing.service";
import { finishCampaignTexts } from "./use-cases";

/**
 * Offers by text (rule 14.9): the step of the 15-minute job that sends them, and the test text.
 * They leave from the live site only, through the messaging service whose registration covers them,
 * from noon to 8 PM in Miami.
 */

/**
 * Whether a campaign can have a text. On the live site only once the messaging service is
 * connected (offerTextsAreSetUp). Off it the screens always have it, and nothing is ever texted.
 */
export function offerTextsAvailable(): boolean {
  return !marketingIsProduction() || offerTextsAreSetUp();
}

/** Texts one run sends. About 3,000 in a day's hours, above what carriers take from us in one. */
const PER_RUN = 100;

const TEXT_ACTOR = systemActor("campaign-texts");

/** The words a campaign's text goes out with. */
export function textOf(campaign: Campaign, now: Date): string {
  return campaignText(campaign.textBody, campaign.offer && offerForEmail(campaign.offer, now));
}

/**
 * First the text that says "you're signed up", to whoever said yes since the last run, then each
 * campaign that's due, once Resend says its email went. Before every text the campaign is checked
 * again (Cancel sending holds at once) and so is the person's yes (sendMessage). Each phone gets a
 * campaign once: its message row has the campaign and the number. A campaign is done when everyone
 * was tried, or when its day's hours end: nobody gets a stray one the day after. When Twilio
 * refuses for a reason that isn't the person's number (no funds, a wrong key, no answer), the run
 * stops there and reports it; the next one carries on, without the one that may have gone.
 */
export async function campaignTextsFlow(now: Date): Promise<JobResult> {
  const counts = { signedUp: 0, sent: 0, notSent: 0, finished: 0, waiting: 0 };
  if (!marketingIsProduction() || !offerTextsAreSetUp()) return { ok: true, counts };
  const started = Date.now();
  const clock = () => new Date(now.getTime() + Date.now() - started);
  const finish = async (campaignId: string) => {
    await runUseCase(finishCampaignTexts, { campaignId }, TEXT_ACTOR, { now: clock() });
    counts.finished += 1;
  };

  const due = [];
  for (const campaign of await campaignsToText(db, now)) {
    if (textValidSeconds(now, textClosesAt(campaign.textDueAt)) === null) await finish(campaign.id);
    else due.push(campaign);
  }
  if (!inTextHours(now)) return { ok: true, counts };

  const stopped = (what: string): JobResult => ({
    ok: false,
    counts,
    notes: [`Twilio didn't take ${what}. See the message's error. The next run carries on.`],
  });
  let left = PER_RUN;

  for (const person of await peopleToConfirm(db, left)) {
    const validSeconds = textValidSeconds(clock(), textClosesAt(now));
    if (validSeconds === null) return { ok: true, counts };
    left -= 1;
    const result = await sendMessage({
      dedupeKey: textsOnKey(person.digits),
      channel: "SMS",
      template: "guest.offer_texts_on",
      data: {},
      to: { address: person.phone, name: person.name },
      audience: "guest",
      links: { customerId: person.customerId },
      requireConsent: "sms_marketing",
      validSeconds,
    });
    if (result === "failed") return stopped("a sign-up confirmation");
    counts[result === "sent" ? "signedUp" : "notSent"] += 1;
  }

  for (const { id, audience, textDueAt, resendBroadcastId } of due) {
    if (left === 0) break;
    const [campaign, broadcast] = await Promise.all([
      getCampaign(db, id, now),
      getBroadcastState(resendBroadcastId),
    ]);
    if (!campaign || broadcast?.status !== "sent") {
      counts.waiting += 1;
      continue;
    }
    // Its code stopped working since (used up): a text about it would be wrong.
    if (campaign.offer && offerSendProblem(campaign.offer, now)) {
      await finish(id);
      continue;
    }
    const text = textOf(campaign, now);
    const people = await nextToText(db, { id, audience }, left);
    let open = true;
    for (const person of people) {
      const validSeconds = textValidSeconds(clock(), textClosesAt(textDueAt));
      open = validSeconds !== null && (await isTextOpen(db, id));
      if (!open || validSeconds === null) break;
      left -= 1;
      const result = await sendMessage({
        dedupeKey: campaignTextKey(id, person.digits),
        channel: "SMS",
        template: "guest.campaign_text",
        data: { text },
        to: { address: person.phone, name: person.name },
        audience: "guest",
        links: { customerId: person.customerId, campaignId: id },
        requireConsent: "sms_marketing",
        validSeconds,
      });
      if (result === "failed") return stopped(`a text of campaign ${id}`);
      counts[result === "sent" ? "sent" : "notSent"] += 1;
    }
    if (open && (await nextToText(db, { id, audience }, 1)).length === 0) await finish(id);
  }
  return { ok: true, counts };
}

/** A test of a campaign's text, as it's saved, to the sender's own mobile number. Not counted. */
export async function sendCampaignTextTestFlow(
  input: { campaignId: string; phone: string | null },
  actor: StaffActor
): Promise<void> {
  requireActorCan(actor, { marketing: ["send"] });
  const now = new Date();
  const campaign = await getCampaign(db, input.campaignId, now);
  if (!campaign) throw new AccessDenied("Campaign not found.", 404);
  if (!campaign.textBody.trim()) throw new UserFacingError("Enter a message.");
  const offer = campaign.offer && offerForEmail(campaign.offer, now);
  const problem = textProblem(campaign.textBody, offer);
  if (problem) throw new UserFacingError(problem);
  const phone = normalizePhone(input.phone);
  if (!phone) throw new UserFacingError("Add a mobile number to your profile.");
  if (!marketingIsProduction()) {
    throw new UserFacingError("Text messages can't be sent from this test site.");
  }
  if (!offerTextsAreSetUp()) throw new UserFacingError(TEXTS_NOT_SET_UP);
  const sent = await sendNow({
    channel: "SMS",
    template: "guest.campaign_text",
    data: { text: textOf(campaign, now) },
    to: { address: phone },
    audience: "team",
    links: {},
  });
  if (!sent) throw new UserFacingError("Twilio, the text service, rejected this message.");
}
