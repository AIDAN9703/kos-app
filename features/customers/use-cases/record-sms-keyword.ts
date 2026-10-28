import { logEvent } from "@/features/history/log";
import { normalizePhone, phoneDigits } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import { setOwnerSmsOptOutByPhone } from "@/features/owner-accounts/queries/owner-accounts.writes";
import * as customerWrites from "../queries/customers.writes";

/**
 * An inbound STOP sets the SMS opt-out of every customer with that phone;
 * START clears it (rule 14.1). Owner accounts whose contact phone it is get
 * the same on sms_opted_out_at (PORTALS 7.3, 10.1 row 40). The Twilio webhook
 * calls it, and so does a send that fails with Twilio error 21610. Repeating
 * a keyword changes nothing.
 */
export const recordSmsKeyword: UseCase<
  { phone: string; keyword: "STOP" | "START" },
  { customers: number; owners: number }
> = async (ctx, input) => {
  const digits = phoneDigits(normalizePhone(input.phone));
  if (!digits) return { customers: 0, owners: 0 };
  const stop = input.keyword === "STOP";
  const ids = await customerWrites.setSmsOptOutByPhone(ctx.tx, digits, stop ? ctx.now : null);
  for (const customerId of ids) {
    await logEvent(ctx, {
      customerId,
      type: EVENT_TYPES.CONSENT_CHANGED,
      // START stands for YES and UNSTOP too, and STOP for its synonyms: the
      // summary names no word.
      summary: stop
        ? "Texts stopped: the guest opted out by text"
        : "Texts back on: the guest opted back in by text",
      contactMethod: "SMS",
      before: { smsOptedOut: !stop },
      after: { smsOptedOut: stop },
      data: { keyword: input.keyword },
    });
  }
  const owners = await setOwnerSmsOptOutByPhone(ctx.tx, digits, stop ? ctx.now : null);
  for (const owner of owners) {
    await logEvent(ctx, {
      ownerAccountId: owner.id,
      type: EVENT_TYPES.CONSENT_CHANGED,
      summary: stop
        ? "Texts stopped: the owner opted out by text"
        : "Texts back on: the owner opted back in by text",
      contactMethod: "SMS",
      before: { smsOptedOut: !stop },
      after: { smsOptedOut: stop },
      data: { keyword: input.keyword },
    });
  }
  return { customers: ids.length, owners: owners.length };
};
