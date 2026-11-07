import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { cronActor, STRIPE_ACTOR, systemActor, type Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

const insertEvent = vi.hoisted(() => vi.fn());
vi.mock("./queries/events.writes", () => ({ insertEvent }));
const postTripUpdate = vi.hoisted(() => vi.fn());
vi.mock("@/features/chat/use-cases/post-trip-update", () => ({ postTripUpdate }));

const { logEvent } = await import("./log");

const now = new Date("2026-10-22T15:00:00.000Z");
const tx = { name: "tx" } as unknown as Tx;
/** A fresh use case: its own ctx.now (a new Date, as runUseCase makes). */
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(now), after: () => {} });
const staff: Actor = { kind: "STAFF", userId: "user-1", roles: ["admin"] };

beforeEach(() => {
  insertEvent.mockReset();
  insertEvent.mockResolvedValue("event-1");
  postTripUpdate.mockReset();
});

describe("logEvent", () => {
  it("writes in ctx.tx at ctx.now with the actor, and returns the id", async () => {
    const id = await logEvent(ctx(staff), {
      tripId: "trip-1",
      type: EVENT_TYPES.PAYMENT_RECORDED,
      summary: "Payment recorded: $500.00 by ZELLE",
      after: { amountCents: 50_000 },
      data: { paymentId: "pay-1" },
    });
    expect(id).toBe("event-1");
    expect(insertEvent).toHaveBeenCalledWith(tx, {
      tripId: "trip-1",
      type: "payment.recorded",
      summary: "Payment recorded: $500.00 by ZELLE",
      after: { amountCents: 50_000 },
      data: { paymentId: "pay-1" },
      channel: null,
      actorKind: "STAFF",
      actorUserId: "user-1",
      createdAt: now,
    });
  });

  it("records which Stripe event, job or system reason acted", async () => {
    const e = { tripId: "trip-1", type: EVENT_TYPES.PAYMENT_RECEIVED, summary: "Paid" } as const;
    await logEvent(ctx({ kind: "STRIPE", eventId: "evt_1" }), e);
    await logEvent(ctx(STRIPE_ACTOR), e);
    await logEvent(ctx(cronActor("tick")), e);
    await logEvent(ctx(systemActor("auth")), e);
    expect(
      insertEvent.mock.calls.map(([, row]) => [row.actorKind, row.actorUserId, row.channel])
    ).toEqual([
      ["STRIPE", null, "stripe:evt_1"],
      ["STRIPE", null, "stripe"],
      ["CRON", null, "cron:tick"],
      ["SYSTEM", null, "system:auth"],
    ]);
  });

  it("keeps a channel the caller gives, even null", async () => {
    const e = { tripId: "trip-1", type: EVENT_TYPES.CONTACT_LOGGED, summary: "Called" } as const;
    await logEvent(ctx(cronActor("tick")), { ...e, channel: "phone" });
    await logEvent(ctx(cronActor("tick")), { ...e, channel: null });
    expect(insertEvent.mock.calls.map(([, row]) => row.channel)).toEqual(["phone", null]);
  });

  it("keeps one use case's events in the order written: 1 ms apart, savepoints included", async () => {
    const e = { tripId: "trip-1", type: EVENT_TYPES.NOTE_ADDED, summary: "Note" } as const;
    const c = ctx(staff);
    await logEvent(c, e);
    await logEvent(c, e);
    await logEvent({ ...c, tx: { name: "savepoint" } as unknown as Tx }, e);
    await logEvent(ctx(staff), e); // another use case at the same time starts again
    expect(insertEvent.mock.calls.map(([, row]) => row.createdAt.toISOString())).toEqual([
      "2026-10-22T15:00:00.000Z",
      "2026-10-22T15:00:00.001Z",
      "2026-10-22T15:00:00.002Z",
      "2026-10-22T15:00:00.000Z",
    ]);
  });

  it("refuses an event with no subject (the event_has_subject CHECK)", async () => {
    await expect(
      logEvent(ctx(staff), { tripBoatId: "tb-1", type: EVENT_TYPES.NOTE_ADDED, summary: "Note" })
    ).rejects.toThrow(/no subject/);
    expect(insertEvent).not.toHaveBeenCalled();
    expect(postTripUpdate).not.toHaveBeenCalled();
  });

  it("hands each event to the trip's messages, in its ctx and at its own time", async () => {
    const c = ctx(staff);
    const paid = {
      tripId: "trip-1",
      type: EVENT_TYPES.PAYMENT_RECORDED,
      summary: "Payment recorded",
      after: { amountCents: 50_000 },
    } as const;
    const confirmed = {
      tripId: "trip-1",
      type: EVENT_TYPES.STAGE_CHANGED,
      summary: "Reserved → Confirmed",
      after: { stage: "CONFIRMED" },
    } as const;
    await logEvent(c, paid);
    await logEvent(c, confirmed);
    expect(postTripUpdate.mock.calls).toEqual([
      [c, paid, new Date("2026-10-22T15:00:00.000Z")],
      [c, confirmed, new Date("2026-10-22T15:00:00.001Z")],
    ]);
  });
});
