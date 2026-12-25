import { describe, expect, it } from "vitest";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import {
  answerByLine,
  answeredLine,
  askNote,
  canAnswer,
  charterParty,
  charterStatusLine,
  charterWhen,
  lateLine,
  waitingOnYou,
  whatHappened,
} from "./owner-charter-page";

// KOS-1055: Sat Nov 28, 11:00 AM–3:00 PM EST at Miami Beach Marina (PORTALS 9.10–9.11).
const TZ = "America/New_York";
const ASKED = new Date("2026-11-05T19:15:00Z");
const DUE = new Date("2026-11-06T19:15:00Z");

function view(
  over: Partial<OwnerCharterView> = {},
  answer: Partial<OwnerCharterView["answer"]> = {}
): OwnerCharterView {
  return {
    tripBoatId: "tb-1",
    tripRef: "KOS-1055",
    stage: "REQUESTED",
    boatId: "boat-1",
    boatName: "Kismet",
    boatImage: null,
    startsAt: new Date("2026-11-28T16:00:00Z"),
    endsAt: new Date("2026-11-28T20:00:00Z"),
    timezone: TZ,
    localWhen: "Sat, Nov 28 · 11:00 AM – 3:00 PM EST",
    guestCount: 8,
    occasion: "Anniversary",
    place: "Miami Beach Marina",
    captainFirstName: null,
    guest: { name: "Maria Lopez", email: "maria@example.com", phone: "+13055550142" },
    guestPriceCents: 310_000,
    payCents: null,
    answer: {
      state: "WAITING",
      askedAt: ASKED,
      dueAt: DUE,
      answerBy: "Fri 2:15 PM EST",
      dueSoon: false,
      answeredAt: null,
      via: null,
      answeredBy: null,
      declineReason: null,
      ...answer,
    },
    bookedAt: null,
    moves: [],
    closed: false,
    textsOn: false,
    ...over,
  };
}

describe("the charter's words", () => {
  it("reads the time and party as the mockups do", () => {
    expect(charterWhen(view())).toBe("Sat, Nov 28 · 11:00 AM–3:00 PM EST");
    expect(charterWhen(view(), new Date("2027-02-01T12:00:00Z"))).toBe(
      "Sat, Nov 28, 2026 · 11:00 AM–3:00 PM EST"
    );
    expect(charterParty(view())).toBe("8 guests · Anniversary");
    expect(charterParty({ guestCount: 1, occasion: null })).toBe("1 guest");
  });

  it("gives both days for a charter over midnight", () => {
    expect(charterWhen(view({ endsAt: new Date("2026-11-29T15:00:00Z") }))).toBe(
      "Sat, Nov 28, 11:00 AM–Sun, Nov 29, 10:00 AM EST"
    );
  });

  it("says the deadline as today, tomorrow or the weekday", () => {
    expect(answerByLine(DUE, TZ, new Date("2026-11-05T20:00:00Z"))).toBe(
      "Answer by tomorrow 2:15 PM EST"
    );
    expect(answerByLine(DUE, TZ, new Date("2026-11-06T13:00:00Z"))).toBe(
      "Answer by today 2:15 PM EST"
    );
    expect(answerByLine(DUE, TZ, new Date("2026-11-04T13:00:00Z"))).toBe(
      "Answer by Fri 2:15 PM EST"
    );
  });

  it("says whose clock a time is on, wherever the boat is", () => {
    const athens = {
      startsAt: new Date("2027-06-12T07:00:00Z"),
      endsAt: new Date("2027-06-12T11:00:00Z"),
      timezone: "Europe/Athens",
    };
    expect(charterWhen(athens)).toBe("Sat, Jun 12 · 10:00 AM–2:00 PM Athens time");
    // Due 1:00 AM Saturday in Athens: tomorrow there, though it's still today in Miami.
    expect(
      answerByLine(
        new Date("2027-06-11T22:00:00Z"),
        "Europe/Athens",
        new Date("2027-06-11T12:00:00Z")
      )
    ).toBe("Answer by tomorrow 1:00 AM Athens time");
  });

  it("says a late yes still goes through while the date is free", () => {
    expect(lateLine(view())).toBe("A yes still goes through while Nov 28 is free.");
  });
});

describe("what can be answered (Waiting on you)", () => {
  it("keeps open asks waiting or late, nothing else", () => {
    const waiting = view();
    const late = view({}, { state: "LATE" });
    const yes = view({}, { state: "YES", answeredAt: ASKED, via: "LINK" });
    const closed = view({ closed: true });
    expect(canAnswer(waiting)).toBe(true);
    expect(canAnswer(late)).toBe(true);
    expect(canAnswer(yes)).toBe(false);
    expect(canAnswer(closed)).toBe(false);
    expect(waitingOnYou([waiting, yes, late, closed])).toEqual([waiting, late]);
  });

  it("asks a booked charter's owner too, and an older automatic yes is just a yes", () => {
    expect(canAnswer(view({ stage: "RESERVED" }))).toBe(true);
    expect(
      canAnswer(view({ stage: "RESERVED" }, { state: "YES", answeredAt: ASKED, via: "AUTO" }))
    ).toBe(false);
  });

  it("says whether the guest has paid under the request (B36)", () => {
    expect(askNote(false)).toBe("Not booked yet: the guest hasn't paid.");
    expect(askNote(true)).toBe("The guest has paid. KOS confirms the booking once you say yes.");
  });
});

describe("charterStatusLine (9.11)", () => {
  it("asks for an answer while waiting, with the deadline", () => {
    expect(charterStatusLine(view())).toEqual({
      text: "Waiting on your answer · by Fri 2:15 PM EST",
      tone: "warning",
      answer: true,
    });
    expect(charterStatusLine(view({}, { state: "LATE" })).text).toBe(
      "The answer window has passed"
    );
  });

  it("says where a booked charter stands", () => {
    expect(charterStatusLine(view({ stage: "RESERVED" }, { state: "YES" })).text).toBe(
      "Booked: the guest paid to hold the date"
    );
    // Asked after the guest paid: the answer is what's left (B33).
    expect(charterStatusLine(view({ stage: "RESERVED" }))).toEqual({
      text: "The guest paid · waiting on your answer · by Fri 2:15 PM EST",
      tone: "warning",
      answer: true,
    });
    expect(charterStatusLine(view({ stage: "RESERVED" }, { state: "LATE" })).text).toBe(
      "The guest paid · waiting on your answer"
    );
    // Over, it's completed, as the Charters list says.
    expect(
      charterStatusLine(view({ stage: "RESERVED" }, { state: "YES" }), {
        now: new Date("2026-11-29T12:00:00Z"),
      }).text
    ).toBe("Completed");
    // One the owner turned down didn't sail on their boat: KOS is still on it.
    expect(
      charterStatusLine(view({ stage: "RESERVED" }, { state: "NO", answeredAt: ASKED }), {
        now: new Date("2026-11-29T12:00:00Z"),
      }).text
    ).toBe("You said you can't do it. KOS is on it.");
    expect(charterStatusLine(view({ stage: "CONFIRMED" }, { state: "YES" })).text).toBe(
      "Confirmed: guest paid, captain assigned"
    );
    expect(charterStatusLine(view({ stage: "COMPLETED" })).text).toBe("Completed");
    expect(charterStatusLine(view({ stage: "CANCELLED" }), { deciding: true }).text).toBe(
      "Cancelled · KOS is settling your share"
    );
  });

  it("says a yes waits on the guest, and a closed request is closed", () => {
    expect(charterStatusLine(view({}, { state: "YES" })).text).toBe(
      "You said yes · waiting on the guest to pay"
    );
    expect(charterStatusLine(view({ stage: "LOST" })).text).toBe("This request is closed");
  });
});

describe("answeredLine (an answer link opened again)", () => {
  const at = new Date("2026-11-05T20:10:00Z");
  it("names the staff member who recorded it", () => {
    expect(
      answeredLine(view({}, { state: "YES", answeredAt: at, via: "PHONE", answeredBy: "Ana" }))
    ).toBe("Ana at KOS recorded your yes at 3:10 PM EST.");
  });
  it("says the owner's own answer", () => {
    expect(answeredLine(view({}, { state: "NO", answeredAt: at, via: "LINK" }))).toBe(
      "You said no at 3:10 PM EST."
    );
    expect(answeredLine(view())).toBeNull();
  });
});

describe("whatHappened is owner-safe", () => {
  it("lists the ask, the answer, the booking and the payout", () => {
    const v = view(
      { stage: "COMPLETED", captainFirstName: "Dan" },
      { state: "YES", answeredAt: new Date("2026-11-05T20:10:00Z"), via: "LINK" }
    );
    const lines = whatHappened(v, {
      lastPayout: { status: "PAID", method: "STRIPE", at: new Date("2026-11-29T15:00:00Z") },
    });
    expect(lines.map((l) => l.text)).toEqual([
      "KOS asked you",
      "You said yes",
      "Booked",
      "Capt. Dan assigned",
      "Completed",
      "Paid",
    ]);
    // Nothing about the guest: the view has no guest fields to leak.
    expect(JSON.stringify(lines)).not.toMatch(/guest/i);
  });

  it("says a booked charter sailed once its time has passed", () => {
    const v = view({ stage: "RESERVED" }, { state: "YES", answeredAt: ASKED, via: "PHONE" });
    const after = new Date(v.endsAt.getTime() + 60_000);
    const before = new Date(v.endsAt.getTime() - 60_000);
    expect(whatHappened(v, { now: after }).map((l) => l.text)).toContain("Sailed");
    expect(whatHappened(v, { now: before }).map((l) => l.text)).not.toContain("Sailed");
  });

  it("never says a charter the owner turned down sailed", () => {
    const v = view({ stage: "RESERVED" }, { state: "NO", answeredAt: ASKED, via: "PORTAL" });
    const after = new Date(v.endsAt.getTime() + 60_000);
    expect(whatHappened(v, { now: after }).map((l) => l.text)).toEqual([
      "KOS asked you",
      "You said you can't do it",
      "Booked",
    ]);
  });

  it("says when it was booked and when its time changed, in order", () => {
    const booked = new Date("2026-11-06T15:00:00Z");
    const moved = {
      at: new Date("2026-11-10T15:00:00Z"),
      startsAt: new Date("2026-11-28T17:00:00Z"),
      endsAt: new Date("2026-11-28T21:00:00Z"),
    };
    const early = { ...moved, at: new Date("2026-11-04T15:00:00Z") };
    const v = view(
      { stage: "CONFIRMED", captainFirstName: "Dan", bookedAt: booked, moves: [early, moved] },
      { state: "YES", answeredAt: new Date("2026-11-05T20:10:00Z"), via: "LINK" }
    );
    const lines = whatHappened(v);
    expect(lines.map((l) => l.text)).toEqual([
      "Time changed to Sat, Nov 28 · 12:00 PM–4:00 PM EST",
      "KOS asked you",
      "You said yes",
      "Booked",
      "Capt. Dan assigned",
      "Time changed to Sat, Nov 28 · 12:00 PM–4:00 PM EST",
    ]);
    expect(lines.find((l) => l.key === "booked")?.at).toEqual(booked);
  });

  it("ends with Cancelled when the change asked the owner again", () => {
    // The change and the new ask are the same moment; the cancellation has no time of its own.
    const changed = new Date("2026-11-10T15:00:00Z");
    const move = {
      at: changed,
      startsAt: new Date("2026-11-28T17:00:00Z"),
      endsAt: new Date("2026-11-28T21:00:00Z"),
    };
    const v = view(
      { stage: "CANCELLED", moves: [move] },
      { state: "YES", askedAt: changed, answeredAt: new Date("2026-11-10T18:00:00Z"), via: "LINK" }
    );
    expect(whatHappened(v).map((l) => l.text)).toEqual([
      "Time changed to Sat, Nov 28 · 12:00 PM–4:00 PM EST",
      "KOS asked you",
      "You said yes",
      "Cancelled",
    ]);
  });

  it("keeps an older automatic yes as it was recorded", () => {
    const v = view({ stage: "RESERVED" }, { state: "YES", answeredAt: ASKED, via: "AUTO" });
    expect(whatHappened(v).map((l) => l.text)).toEqual(["OK recorded automatically", "Booked"]);
  });
});
