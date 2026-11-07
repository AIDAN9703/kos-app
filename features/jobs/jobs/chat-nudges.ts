import { db } from "@/database/client";
import type { ChatSide } from "@/features/chat/domain/chat-access";
import { NUDGE_LOOKBACK_MS, nudgeDue } from "@/features/chat/domain/unread";
import { nudgeCandidates } from "@/features/chat/queries/chat.reads";
import { claimChatNudge } from "@/features/chat/use-cases";
import { brokerLink } from "@/features/messaging/alerts";
import { brokerOnlyAddresses } from "@/features/messaging/queries/messages.reads";
import { assigneeOrTeam } from "@/features/messaging/recipients";
import { sendMessage } from "@/features/messaging/send";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import type { JobResult } from "../job.types";
import { forEachItem, JobTally } from "./tally";

type Candidate = Awaited<ReturnType<typeof nudgeCandidates>>[number];

const SIDES: readonly ChatSide[] = ["guest", "team"];

/**
 * "You have a new message about your trip KOS-1005" (ARCHITECTURE 7.1):
 * an email to a side of a trip's conversation when a line has waited
 * unread for 10 minutes, at most once an hour per trip and side (nudgeDue).
 * The guest at their email (off production, Resend's test inbox, as all
 * guest mail), with a link to the trip's messages that signs them in first
 * when they aren't. The team at the trip's assignee, else the team alert
 * address (assigneeOrTeam), with a link to the trip's Messages panel in
 * their portal. A nudge is claimed before it's sent (claimChatNudge), so
 * runs never send one twice; a send that fails is retried by
 * retry-messages under the same key.
 */
export async function chatNudges(now: Date): Promise<JobResult> {
  const tally = new JobTally("chat-nudges", ["candidates", "notDue", "noRecipient"]);
  const since = new Date(now.getTime() - NUDGE_LOOKBACK_MS);
  for (const side of SIDES) {
    const candidates = await nudgeCandidates(db, side, since);
    tally.add("candidates", candidates.length);
    await forEachItem(
      candidates,
      tally,
      (c) => `the ${side} on trip ${c.tripId}`,
      async (c) => {
        const to =
          side === "guest" ? (c.guestEmail ? [c.guestEmail] : []) : assigneeOrTeam(c.assigneeEmail);
        if (!nudgeDue(c, now)) return tally.add("notDue");
        if (to.length === 0) return tally.add("noRecipient");
        const { claimed } = await runUseCase(
          claimChatNudge,
          { conversationId: c.conversationId, side },
          cronActor("chat-nudges"),
          { now }
        );
        if (!claimed) return tally.add("notDue");
        const key = `chat_nudge:${c.conversationId}:${side}:${now.toISOString()}`;
        if (side === "guest") await nudgeGuest(c, to[0], key, tally);
        else await nudgeTeam(c, to, key, tally);
      }
    );
  }
  return tally.result();
}

async function nudgeGuest(c: Candidate, address: string, key: string, tally: JobTally) {
  tally.sent(
    await sendMessage({
      dedupeKey: key,
      channel: "EMAIL",
      template: "guest.new_message",
      data: {
        name: c.guestName,
        tripRef: formatTripRef(c.number),
        url: `${getBaseUrl()}/profile/messages/${c.tripId}`,
      },
      to: { address, name: c.guestName },
      audience: "guest",
      links: { customerId: c.customerId, tripId: c.tripId },
    })
  );
}

async function nudgeTeam(c: Candidate, addresses: string[], key: string, tally: JobTally) {
  const tripRef = formatTripRef(c.number);
  const link = `${getBaseUrl()}/admin/trips/${c.tripId}#messages`;
  const brokers = await brokerOnlyAddresses(db, addresses);
  for (const address of addresses) {
    tally.sent(
      await sendMessage({
        dedupeKey: `${key}:to:${address}`,
        channel: "EMAIL",
        template: "team.alert",
        data: {
          kind: "chat_message",
          subject: `New message about ${tripRef}`,
          heading: `${c.guestName || "The guest"} wrote about ${tripRef}`,
          lines: [
            { label: "Trip", value: tripRef },
            { label: "Guest", value: c.guestName || null },
          ],
          note: "Read it and reply in the trip's Messages.",
          link: brokers.has(address) ? brokerLink(link) : link,
          tripId: c.tripId,
        },
        to: { address },
        audience: "team",
        links: { tripId: c.tripId },
      })
    );
  }
}
