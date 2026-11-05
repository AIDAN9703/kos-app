import { logEvent } from "@/features/history/log";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import type { CreateTripInput } from "@/features/trips/trip.types";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

/**
 * Starts a trip from the inquiry (rule 5.1), in one transaction: createTrip for
 * the inquiry's customer with inquiryId set, the inquiry CONVERTED, and the
 * event, so conversion can be reported. The trip keeps the inquiry's
 * occasion unless given, and its assignee while they may still have it (an
 * admin, or the guest's broker now: assigneeForNew); otherwise it goes where
 * a new trip would.
 */
export const convertInquiry: UseCase<
  { inquiryId: string; trip: Omit<CreateTripInput, "customer" | "inquiryId"> },
  { tripId: string; number: number }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { inquiry: ["edit"] });
  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  assertInquiryMove(inquiry.status, "CONVERTED");

  const { tripId, number } = await createTrip(ctx, {
    ...input.trip,
    customer: { customerId: inquiry.customerId },
    inquiryId: inquiry.id,
    staffUserId: input.trip.staffUserId,
    occasion: input.trip.occasion ?? inquiry.occasion,
  });

  await inquiryWrites.updateInquiry(ctx.tx, inquiry.id, {
    status: "CONVERTED",
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    tripId,
    type: EVENT_TYPES.INQUIRY_CONVERTED,
    summary: `Inquiry became ${formatTripRef(number)}`,
    before: { status: inquiry.status },
    after: { status: "CONVERTED", tripId },
    data: { tripId, number },
  });
  return { tripId, number };
};
