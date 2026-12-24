import { receiveTextMessage } from "@/features/chat/use-cases/receive-text-message";
import { findCustomersByPhone } from "@/features/customers/queries/customers.reads";
import { lockCustomer } from "@/features/customers/queries/customers.writes";
import { applyConsent } from "@/features/customers/use-cases/record-consent";
import { logEvent } from "@/features/history/log";
import { submitInquiry } from "@/features/inquiries/use-cases/submit-inquiry";
import { alertTeam } from "@/features/messaging/alerts";
import { normalizePhone, phoneDigits } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { UseCase } from "@/shared/lib/use-case";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import {
  lastTextTo,
  leadForText,
  ownerByPhone,
  textRecorded,
  tripForText,
} from "../queries/inbound-text.reads";

const DAY_MS = 86_400_000;
/** A text answers one KOS sent this recently. */
const ANSWERS_WITHIN_DAYS = 30;
/** Something left on board: a text this soon after a trip is still about it. */
const AFTER_TRIP_DAYS = 7;

/** Where consent to texts came from when someone wrote to KOS first (rule 14.1). */
const TEXTED_FIRST = "texted KOS";

/** "" when there's nothing to read; a picture stays in Twilio, so it's only counted. */
function wordsOf(body: string, pictures: number): string {
  const sent = pictures > 0 ? `[${plural(pictures, "picture")}, in Twilio]` : "";
  return [body.trim(), sent].filter(Boolean).join("\n").slice(0, 4000);
}

/**
 * A text someone sent the KOS number, other than STOP, START and HELP: it lands where the
 * team works, and they're emailed at once (rule 14.6).
 * - An owner answering a text about their boat, or whose number is no guest's: their Activity.
 * - A guest with an open trip, or one that ended in the last week: that trip's Messages.
 *   The team's answer there goes back as a text (sendChatMessage).
 * - A guest with an open lead: that lead's Activity, and the bell once it had been answered.
 * - Anyone else: a new lead.
 * Writing to KOS first is a yes to texts back. It never lifts a STOP, and never counts as a yes
 * to offers. `tripOnly`: a bare CANCEL, which the carrier takes for STOP; it's passed on only
 * when they have a trip it may be about. `asksToStop`: they asked for no more texts, in their own
 * words, so it's no yes. Nor is an answer to a campaign's text.
 */
export const recordInboundText: UseCase<
  {
    phone: string;
    body: string;
    sid: string;
    pictures: number;
    tripOnly?: boolean;
    asksToStop?: boolean;
  },
  { landed: "owner" | "trip" | "lead" | "new lead" | "nowhere" }
> = async (ctx, input) => {
  const phone = normalizePhone(input.phone);
  const digits = phoneDigits(phone);
  const words = wordsOf(input.body, input.pictures);
  if (!phone || !digits || !words) return { landed: "nowhere" };
  const recently = new Date(ctx.now.getTime() - ANSWERS_WITHIN_DAYS * DAY_MS);
  if (await textRecorded(ctx.tx, input.sid, recently)) return { landed: "nowhere" };

  const shown = formatPhoneNumberForDisplay(phone);
  const last = await lastTextTo(ctx.tx, digits, recently);
  const guests = await findCustomersByPhone(ctx.tx, digits);
  const alert = (who: string, about: string | null, link: { tripId?: string; inquiryId?: string; link?: string }) =>
    ctx.after(() =>
      alertTeam({
        kind: "guest_text",
        subject: `Text from ${who}`,
        heading: about ? `${who} texted about ${about}` : `${who} sent a text`,
        lines: [
          { label: "Message", value: words },
          { label: "Phone", value: shown },
        ],
        ...link,
        dedupeKey: `team:guest_text:${input.sid}`,
      })
    );

  const owner = last?.ownerAccountId || guests.length === 0 ? await ownerByPhone(ctx.tx, digits) : null;
  if (owner) {
    if (input.tripOnly) return { landed: "nowhere" };
    await logEvent(ctx, {
      ownerAccountId: owner.id,
      type: EVENT_TYPES.CONTACT_RECEIVED,
      summary: "Text from the owner",
      content: words,
      contactMethod: "SMS",
      data: { messageSid: input.sid, phone },
    });
    alert(owner.name, null, { link: `/admin/directory/owners/${owner.id}` });
    return { landed: "owner" };
  }

  // Someone the last text was to comes first when several people share a phone.
  const ids = guests.map((g) => g.id).sort((a, b) => Number(b === last?.customerId) - Number(a === last?.customerId));
  const agrees = !input.asksToStop && !last?.campaignId;
  const agree = async (customerId: string) => {
    if (!agrees) return;
    await applyConsent(ctx, await lockCustomer(ctx.tx, customerId), {
      kind: "SMS",
      given: true,
      source: TEXTED_FIRST,
    });
  };
  const nameOf = (customerId: string) => guests.find((g) => g.id === customerId)?.name ?? shown;

  const trip = await tripForText(ctx.tx, ids, {
    textedAbout: last?.tripId ?? null,
    endedSince: new Date(ctx.now.getTime() - AFTER_TRIP_DAYS * DAY_MS),
  });
  if (trip) {
    const saved = await receiveTextMessage(ctx, { tripId: trip.id, sid: input.sid, body: words });
    if (!saved) return { landed: "nowhere" };
    if (!input.tripOnly) await agree(trip.customerId);
    alert(nameOf(trip.customerId), formatTripRef(trip.number), {
      tripId: trip.id,
      link: `/admin/trips/${trip.id}#messages`,
    });
    return { landed: "trip" };
  }
  if (input.tripOnly) return { landed: "nowhere" };

  const lead = await leadForText(ctx.tx, ids);
  if (lead) {
    await agree(lead.customerId);
    await logEvent(ctx, {
      inquiryId: lead.id,
      customerId: lead.customerId,
      type: EVENT_TYPES.CONTACT_RECEIVED,
      summary: "Text from the guest",
      content: words,
      contactMethod: "SMS",
      data: { messageSid: input.sid, phone },
    });
    alert(nameOf(lead.customerId), null, { inquiryId: lead.id });
    return { landed: "lead" };
  }

  // The new lead's own alert tells the team.
  const known = guests.find((g) => g.id === ids[0]);
  await submitInquiry(ctx, {
    contact: {
      name: known?.name ?? `Guest ${shown}`,
      email: known?.email ?? null,
      phone,
      source: "inquiry",
      ...(agrees && { smsConsent: { given: true, source: TEXTED_FIRST } }),
    },
    source: "PHONE",
    message: words,
  });
  return { landed: "new lead" };
};
