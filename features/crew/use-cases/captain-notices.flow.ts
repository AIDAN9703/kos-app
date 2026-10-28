import { db } from "@/database/client";
import { sendMessage, type SendResult } from "@/features/messaging/send";
import type { TemplateData } from "@/features/messaging/templates";
import {
  captainSheet,
  captainTextTo,
  noticeStillDue,
  type CaptainContact,
  type CaptainSheetFacts,
} from "../domain/captain-sheet";
import { getCaptainSheet } from "../queries/captain-sheet.reads";

/**
 * The captain's notices (PORTALS 10.1 row 25), sent after the event commits.
 * Each goes by email and, when the captain has a number and hasn't turned
 * texts off, by text. Off production the email goes to the test inbox and
 * the text is skipped, as for every message (resolveDelivery). Linked to the
 * trip, so they show on its timeline.
 */

type CaptainTemplate = "captain.trip_assigned" | "captain.trip_tomorrow" | "captain.trip_cancelled";
type Captained = CaptainSheetFacts & { captain: CaptainContact };

/** The email, then the text under `<key>:to:<number>` (section 7's key for a second recipient). */
async function emailAndText<T extends CaptainTemplate>(
  facts: Captained,
  template: T,
  data: TemplateData[T],
  dedupeKey: string
): Promise<SendResult[]> {
  const { captain } = facts;
  const base = { template, data, audience: "crew" as const, links: { tripId: facts.tripId } };
  const results = [
    await sendMessage({
      ...base,
      dedupeKey,
      channel: "EMAIL",
      to: { address: captain.email, name: captain.name },
    }),
  ];
  const phone = captainTextTo(captain);
  if (phone) {
    results.push(
      await sendMessage({
        ...base,
        dedupeKey: `${dedupeKey}:to:${phone}`,
        channel: "SMS",
        to: { address: phone, name: captain.name },
      })
    );
  }
  return results;
}

/** One notice about this trip boat to its captain. Returns what each send did. */
export function sendCaptainNotice(
  facts: Captained,
  notice:
    | { template: "captain.trip_assigned"; issuedAt: string }
    | { template: "captain.trip_tomorrow" }
    | { template: "captain.trip_cancelled"; why: "CANCELLED" | "TAKEN_OFF" },
  dedupeKey: string
): Promise<SendResult[]> {
  const sheet = captainSheet(facts);
  switch (notice.template) {
    case "captain.trip_assigned":
      return emailAndText(facts, notice.template, { sheet, issuedAt: notice.issuedAt }, dedupeKey);
    case "captain.trip_tomorrow":
      return emailAndText(facts, notice.template, { sheet }, dedupeKey);
    case "captain.trip_cancelled":
      return emailAndText(facts, notice.template, { sheet, why: notice.why }, dedupeKey);
  }
}

/**
 * captain.trip_assigned: the trip sheet and a calendar invite, from
 * assignCaptain's ctx.after once a captain is put on a boat or changed. It
 * reads the boat as committed and sends nothing if it has moved on since
 * (another captain, the boat dropped, the trip closed). Never throws.
 */
export async function sendCaptainAssignedFlow(input: {
  tripBoatId: string;
  captainUserId: string;
  dedupeKey: string;
  /** ISO: when they were assigned (the invite's stamp). */
  issuedAt: string;
}): Promise<SendResult[]> {
  try {
    const facts = await getCaptainSheet(db, input.tripBoatId);
    if (!facts || !noticeStillDue(facts, input.captainUserId)) return [];
    return await sendCaptainNotice(
      facts,
      { template: "captain.trip_assigned", issuedAt: input.issuedAt },
      input.dedupeKey
    );
  } catch (error) {
    console.error(`[captain notice] trip boat ${input.tripBoatId}:`, error);
    return ["failed"];
  }
}
