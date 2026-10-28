import { describe, expect, it } from "vitest";
import { timelineActorName, timelineChip } from "./auto-chip";

describe("timelineChip", () => {
  it("chips an event by who acted: the jobs, the system and Stripe are Auto, the owner is Owner", () => {
    expect(timelineChip({ kind: "event", type: "trip.owner_asked", actorKind: "CRON" })).toBe("AUTO");
    expect(timelineChip({ kind: "event", type: "payment.received", actorKind: "STRIPE" })).toBe("AUTO");
    expect(timelineChip({ kind: "event", type: "inquiry.closed", actorKind: "SYSTEM" })).toBe("AUTO");
    expect(timelineChip({ kind: "event", type: "trip.owner_confirmed", actorKind: "OWNER" })).toBe("OWNER");
    expect(timelineChip({ kind: "event", type: "trip.note", actorKind: "STAFF" })).toBeNull();
    expect(timelineChip({ kind: "event", type: "trip.requested", actorKind: "GUEST" })).toBeNull();
    expect(timelineChip({ kind: "event", type: "trip.note" })).toBeNull();
  });

  it("chips only the messages automation sends", () => {
    expect(timelineChip({ kind: "message", type: "guest.balance_reminder" })).toBe("AUTO");
    expect(timelineChip({ kind: "message", type: "captain.trip_tomorrow" })).toBe("AUTO");
    expect(timelineChip({ kind: "message", type: "team.alert" })).toBe("AUTO");
    expect(timelineChip({ kind: "message", type: "guest.reply" })).toBeNull();
    expect(timelineChip({ kind: "message", type: "guest.trip_link" })).toBeNull();
  });
});

describe("timelineActorName", () => {
  it("drops Automatic and System beside an Auto chip, and keeps Stripe and people", () => {
    expect(timelineActorName({ actorName: "Automatic", actorKind: "CRON" }, "AUTO")).toBeNull();
    expect(timelineActorName({ actorName: "System", actorKind: "SYSTEM" }, "AUTO")).toBeNull();
    expect(timelineActorName({ actorName: "Stripe", actorKind: "STRIPE" }, "AUTO")).toBe("Stripe");
    expect(timelineActorName({ actorName: "Jane Ortiz", actorKind: "OWNER" }, "OWNER")).toBe("Jane Ortiz");
    expect(timelineActorName({ actorName: "Luke Ward", actorKind: "STAFF" }, null)).toBe("Luke Ward");
  });
});
