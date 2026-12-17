import "server-only";

import { z } from "zod";
import { assertTripAccess } from "@/features/trips/trip-access";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { replyToTripGuest as replyToTripGuestUseCase } from "./use-cases";

/**
 * Reply on the trip page (PORTALS 6.1 b, 9.3): email or text the trip's
 * guest. Needs trip:send on the trip, as the quote and the pay link do (a
 * broker: their own). A lead's reply is inquiries.data.ts' replyToLead.
 */

const replySchema = z.object({
  tripId: z.string().guid("That trip id isn't valid."),
  channel: z.enum(["EMAIL", "SMS"]),
  text: z.string().trim().min(1, "Write your reply first.").max(5000),
  /** The reply box's one-time key: a double submit sends once. */
  replyKey: z.string().trim().min(8).max(80).optional(),
});

export async function replyToTripGuest(raw: unknown): Promise<void> {
  const input = parseOrThrow(replySchema, raw);
  const { user } = await assertTripAccess(input.tripId, "send");
  await runUseCase(replyToTripGuestUseCase, input, staffActor(user));
}
