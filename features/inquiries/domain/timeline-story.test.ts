import { describe, expect, it } from "vitest";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { guestMessageWords, isFromOldApp, timelineStory } from "./timeline-story";

let n = 0;
function row(over: Partial<Omit<TimelineItem, "at">> & { at: string }): TimelineItem {
  n += 1;
  return {
    id: `row-${n}`,
    kind: "event",
    type: "trip.created",
    summary: "Trip created",
    content: null,
    actorName: null,
    actorKind: "STAFF",
    data: null,
    ...over,
    at: new Date(over.at),
  };
}

const OLD = { legacyBookingId: "b-1" };
const words = (items: TimelineItem[]) => items.map((i) => i.summary);

describe("timelineStory", () => {
  // KOS-1005 as it came over from the old app, newest first.
  const migrated = [
    row({
      at: "2026-10-27T16:17:00Z",
      type: "trip.owner_confirmed",
      summary: "Owner's OK recorded",
    }),
    row({
      at: "2026-10-22T20:29:00Z",
      type: "trip.migrated",
      summary: "Moved to the new trip model",
      actorKind: "SYSTEM",
    }),
    row({
      at: "2026-10-17T04:21:00Z",
      type: "booking.confirmed",
      summary: "Booking confirmed and the confirmation emailed to the guest",
      data: OLD,
    }),
    row({
      at: "2026-10-17T04:19:10Z",
      type: "booking.status_changed",
      summary: "Status: proposed → booked",
      actorKind: "STRIPE",
      data: { ...OLD, reason: "Payment verified" },
    }),
    row({
      at: "2026-10-17T04:19:00Z",
      type: "legacy.status_changed",
      summary: "Status PROPOSED → BOOKED (before the rebuild)",
      actorKind: "SYSTEM",
      data: { from: "PROPOSED", to: "BOOKED", reason: "Payment verified" },
    }),
    row({
      at: "2026-10-17T04:18:30Z",
      type: "booking.updated",
      summary: "Proposal text failed to send — resend from this page",
      actorKind: "SYSTEM",
      data: { ...OLD, smsSent: false, emailSent: true },
    }),
    row({
      at: "2026-10-17T04:18:20Z",
      type: "booking.updated",
      summary: "Financials captured at booking creation",
      data: OLD,
    }),
    row({
      at: "2026-10-17T04:18:10Z",
      type: "booking.draft_published",
      summary: "Proposal published (customer link)",
      data: OLD,
    }),
    row({
      at: "2026-10-17T04:18:05Z",
      type: "booking.status_changed",
      summary: "Status: inquiry → proposed",
      data: { ...OLD, reason: "Priced into a proposal" },
    }),
    row({
      at: "2026-10-17T04:18:00Z",
      type: "legacy.status_changed",
      summary: "Status INQUIRY → PROPOSED (before the rebuild)",
      data: { from: "INQUIRY", to: "PROPOSED", reason: "Priced into a proposal" },
    }),
    row({
      at: "2026-10-17T04:15:00Z",
      type: "lead.created",
      summary: "Inquiry received",
      actorKind: "SYSTEM",
      data: OLD,
    }),
  ];

  it("folds the old app's rows and keeps what happened since", () => {
    const story = timelineStory(migrated);
    expect(words(story.recent)).toEqual(["Owner's OK recorded"]);
    expect(words(story.earlier)).toEqual([
      "Booking confirmed and the confirmation emailed to the guest",
      "Proposed → Booked: payment verified",
      "Sent the guest the proposal link",
      "Inquiry → Proposed: priced into a proposal",
      "Inquiry received",
    ]);
  });

  it("never shows raw status or field names, or the old suffix", () => {
    const story = timelineStory([
      row({
        at: "2026-10-21T19:08:00Z",
        type: "legacy.status_changed",
        summary: "Status BOOKED → COMPLETED (before the rebuild)",
        actorKind: "SYSTEM",
        data: { from: "BOOKED", to: "COMPLETED" },
      }),
      row({
        at: "2026-09-30T01:30:00Z",
        type: "booking.updated",
        summary: "Updated: tripWindow, pricing",
        data: OLD,
      }),
      row({
        at: "2026-09-30T01:20:00Z",
        type: "booking.updated",
        summary: "Updated: somethingNew",
        data: OLD,
      }),
      row({
        at: "2026-07-23T17:00:00Z",
        type: "booking.status_changed",
        summary: "Status: draft → approved",
        data: OLD,
      }),
      row({
        at: "2026-07-23T16:00:00Z",
        type: "booking.contact_logged",
        summary: "Contact logged (PHONE)",
        data: OLD,
      }),
      row({
        at: "2026-07-23T15:00:00Z",
        type: "booking.payment_received",
        summary: "booking.payment_received",
        data: OLD,
      }),
      row({
        at: "2026-07-23T14:00:00Z",
        type: "note.added",
        summary: "Staff notes (before the rebuild)",
        content: "VIP",
      }),
    ]);
    expect(story.recent).toEqual([]);
    expect(words(story.earlier)).toEqual([
      "Booked → Completed",
      "Changed the times, the price",
      "Changed the details",
      "Proposed → Booked",
      "Logged a call",
      "Payment received",
      "Staff notes",
    ]);
    expect(story.earlier[6].content).toBe("VIP");
  });

  it("pairs a status change's two copies only when they're the same move", () => {
    // A person's timeline: another trip's change, logged a minute apart.
    const story = timelineStory([
      row({
        at: "2026-10-17T04:19:30Z",
        type: "booking.status_changed",
        summary: "Status: inquiry → proposed",
        data: OLD,
      }),
      row({
        at: "2026-10-17T04:19:00Z",
        type: "legacy.status_changed",
        summary: "Status PROPOSED → BOOKED (before the rebuild)",
        data: { from: "PROPOSED", to: "BOOKED" },
      }),
    ]);
    expect(words(story.earlier)).toEqual(["Inquiry → Proposed", "Proposed → Booked"]);
  });

  it("keeps a failure to send when nothing after it shows the guest had it", () => {
    const story = timelineStory([
      row({
        at: "2026-10-17T04:18:30Z",
        type: "booking.updated",
        summary: "Proposal text failed to send — resend from this page",
        data: OLD,
      }),
      row({
        at: "2026-10-17T04:18:00Z",
        type: "legacy.status_changed",
        summary: "Status INQUIRY → PROPOSED (before the rebuild)",
        data: { from: "INQUIRY", to: "PROPOSED" },
      }),
    ]);
    expect(words(story.earlier)).toEqual(["Proposal text failed to send", "Inquiry → Proposed"]);
  });

  it("drops a failed message once the same one went out later", () => {
    const email = (at: string, status: "SENT" | "FAILED", subject = "Balance due · KOS-1005") =>
      row({
        at,
        kind: "message",
        type: "guest.balance_due",
        summary: `Email to a@b.co: ${subject}`,
        messageStatus: status,
        data: { channel: "EMAIL", to: "a@b.co", subject },
      });
    const text = row({
      at: "2026-10-20T10:00:00Z",
      kind: "message",
      type: "guest.balance_due",
      summary: "Text to +1…",
      messageStatus: "FAILED",
      data: { channel: "SMS", to: "+13055550142", subject: null },
    });
    const story = timelineStory([
      email("2026-10-21T10:00:00Z", "SENT"),
      text,
      email("2026-10-20T09:00:00Z", "FAILED"),
    ]);
    // The email went the next day; the text never did.
    expect(
      story.recent.map(
        (r) => `${r.data && (r.data as { channel: string }).channel} ${r.messageStatus}`
      )
    ).toEqual(["EMAIL SENT", "SMS FAILED"]);
    // On a person's timeline the same email for another trip went: this one still didn't.
    const other = timelineStory([
      email("2026-10-21T10:00:00Z", "SENT", "Balance due · KOS-1009"),
      email("2026-10-20T09:00:00Z", "FAILED"),
    ]);
    expect(other.recent.map((r) => r.messageStatus)).toEqual(["SENT", "FAILED"]);
  });

  it("drops a failed payment once that payment came in, and keeps it otherwise", () => {
    const failed = row({
      at: "2026-10-20T10:00:00Z",
      type: "payment.failed",
      summary: "Bank payment of $500.00 failed",
      data: { paymentId: "p-1", paymentIntentId: "pi_1" },
    });
    const paid = row({
      at: "2026-10-22T10:00:00Z",
      type: "payment.received",
      summary: "Payment received: $500.00 by bank",
      data: { paymentId: "p-1", paymentIntentId: "pi_1" },
    });
    const another = row({
      at: "2026-10-22T10:00:00Z",
      type: "payment.received",
      summary: "Payment received: $200.00 by card",
      data: { paymentId: "p-2", paymentIntentId: "pi_2" },
    });
    expect(words(timelineStory([paid, failed]).recent)).toEqual([
      "Payment received: $500.00 by bank",
    ]);
    expect(words(timelineStory([another, failed]).recent)).toEqual([
      "Payment received: $200.00 by card",
      "Bank payment of $500.00 failed",
    ]);
    expect(words(timelineStory([failed]).recent)).toEqual(["Bank payment of $500.00 failed"]);
  });

  it("keeps one boat's failed owner payout when another boat's went", () => {
    const failed = row({
      at: "2026-10-30T10:00:00Z",
      type: "owner_payout.failed",
      summary: "Owner transfer of $3,913.00 didn't go: no account",
      data: { payoutId: "op-a", paymentId: "p-1" },
    });
    // The other boat's share of the same guest payment.
    const otherBoat = row({
      at: "2026-10-30T10:00:01Z",
      type: "owner_payout.split",
      summary: "Owner share set aside from the guest's payment: $2,000.00",
      data: { payoutId: "op-b", paymentId: "p-1" },
    });
    const retried = row({
      at: "2026-10-31T10:00:00Z",
      type: "owner_payout.split",
      summary: "Owner share set aside from the guest's payment: $3,913.00",
      data: { payoutId: "op-a", paymentId: "p-1" },
    });
    expect(timelineStory([otherBoat, failed]).recent).toHaveLength(2);
    expect(words(timelineStory([retried, otherBoat, failed]).recent)).toEqual([
      "Owner share set aside from the guest's payment: $3,913.00",
      "Owner share set aside from the guest's payment: $2,000.00",
    ]);
  });

  it("drops the proposal's failed text for a viewer with no event data (a broker)", () => {
    // timelineWithoutEconomics: no data on events, so the stage comes from the words.
    const blind = migrated.map((r) => (r.kind === "event" ? { ...r, data: null } : r));
    const story = timelineStory(blind);
    expect(words(story.earlier)).not.toContain("Proposal text failed to send");
    expect(words(story.earlier)).toContain("Proposed → Booked");
  });

  it("drops an old failed-to-send once a new-app stage change moved past the proposal", () => {
    const story = timelineStory([
      row({ at: "2026-10-25T10:00:00Z", type: "trip.stage_changed", summary: "Quoted → Reserved" }),
      row({
        at: "2026-10-17T04:18:30Z",
        type: "booking.updated",
        summary: "Proposal text failed to send — resend from this page",
        data: OLD,
      }),
    ]);
    expect(words(story.earlier)).toEqual([]);
  });

  it("says system lines in the page's words: team alerts, where a lead came from, who has it", () => {
    const story = timelineStory([
      row({
        at: "2026-10-30T03:47:00Z",
        type: "broker.changed",
        summary: "Broker changed on Aidan Alexander: rate set to 10%",
      }),
      row({
        at: "2026-10-30T03:47:00Z",
        type: "inquiry.assigned",
        summary: "Inquiry assigned to Kos Admin",
      }),
      row({
        at: "2026-10-23T14:42:26Z",
        kind: "message",
        type: "team.alert",
        summary: "Email to luke@kosyachts.com: New inquiry: Aidan Alexander",
        messageStatus: "SENT",
        data: { channel: "EMAIL" },
      }),
      row({
        at: "2026-10-23T14:42:25Z",
        type: "inquiry.received",
        summary: "Inquiry received: GetMyBoat",
        actorKind: "SYSTEM",
      }),
    ]);
    expect(words(story.recent)).toEqual([
      "Commission rate set to 10%",
      "Assigned to Kos Admin",
      "Emailed the team: “New inquiry: Aidan Alexander”",
      "Lead came in from GetMyBoat",
    ]);
  });

  it("keeps a guest's own email line as it is", () => {
    const story = timelineStory([
      row({
        at: "2026-10-23T14:42:26Z",
        kind: "message",
        type: "guest.inquiry_received",
        summary: "Email to a@b.co: We got your request",
        messageStatus: "SENT",
        data: { channel: "EMAIL" },
      }),
    ]);
    expect(words(story.recent)).toEqual(["Email to a@b.co: We got your request"]);
  });

  it("shows a reply once: its event, not the message that echoes it", () => {
    const reply = row({
      at: "2026-10-26T23:05:58Z",
      type: "contact.logged",
      summary: "Emailed the guest",
      content: "hi",
    });
    const echo = row({
      at: "2026-10-26T23:05:58Z",
      kind: "message",
      type: "guest.reply",
      summary: "Email to a@b.co: About your trip",
      messageStatus: "SENT",
      data: { channel: "EMAIL" },
    });
    const failed = { ...echo, id: "failed", messageStatus: "FAILED" as const };
    expect(words(timelineStory([echo, reply]).recent)).toEqual(["Emailed the guest"]);
    expect(timelineStory([failed, reply]).recent).toHaveLength(2);
  });
});

describe("guestMessageWords", () => {
  const guest = { name: "Aidan Alexander", tripRef: "KOS-1007" };
  const message = (type: string, summary: string, status: TimelineItem["messageStatus"] = "SENT") =>
    row({
      at: "2026-11-02T17:42:00Z",
      kind: "message",
      type,
      summary,
      messageStatus: status,
      data: { channel: summary.startsWith("Text") ? "SMS" : "EMAIL" },
    });

  it("names the guest by first name, with no address and no trip reference", () => {
    expect(
      guestMessageWords(
        message(
          "guest.payment_receipt",
          "Email to aidanalexander97@gmail.com: Payment received — KOS-1007"
        ),
        guest
      )
    ).toBe("Emailed Aidan: Payment received");
    expect(
      guestMessageWords(message("guest.trip_link", "Text to +17246889698: Trip link"), guest)
    ).toBe("Texted Aidan: Trip link");
  });

  it("says Email to or Text to, not Emailed, until it went (the chip says why)", () => {
    expect(
      guestMessageWords(
        message("guest.trip_link", "Text to +17246889698: Trip link", "SKIPPED"),
        guest
      )
    ).toBe("Text to Aidan: Trip link");
    expect(
      guestMessageWords(
        message("guest.payment_receipt", "Email to a@b.co: Payment received — KOS-1007", "FAILED"),
        guest
      )
    ).toBe("Email to Aidan: Payment received");
    expect(
      guestMessageWords(
        message("guest.trip_confirmed", "Email to a@b.co: Booking confirmed", "SENDING"),
        guest
      )
    ).toBe("Email to Aidan: Booking confirmed");
  });

  it("keeps the rest of the subject: a boat, or another trip's reference", () => {
    expect(
      guestMessageWords(
        message(
          "guest.trip_link",
          "Email to a@b.co: Your trip is ready to book — 30ft 2022 Pontoon with Slide"
        ),
        guest
      )
    ).toBe("Emailed Aidan: Your trip is ready to book — 30ft 2022 Pontoon with Slide");
    expect(
      guestMessageWords(
        message("guest.payment_receipt", "Email to a@b.co: Payment received — KOS-1042"),
        guest
      )
    ).toBe("Emailed Aidan: Payment received — KOS-1042");
  });

  it("says the guest when there's no name", () => {
    expect(
      guestMessageWords(
        message("guest.balance_due", "Email to a@b.co: Your balance is due today — KOS-1007"),
        { name: "  ", tripRef: "KOS-1007" }
      )
    ).toBe("Emailed the guest: Your balance is due today");
  });

  it("leaves everyone else's messages and every event as they are", () => {
    const captain = message("captain.trip_assigned", "Text to +15550001111: Trip assigned");
    const alert = message("team.alert", "Email to luke@kosyachts.com: Payment received: KOS-1007");
    const event = row({
      at: "2026-11-02T17:42:00Z",
      type: "payment.received",
      summary: "Payment received: $519.95 by card",
    });
    expect([captain, alert, event].map((i) => guestMessageWords(i, guest))).toEqual([
      "Text to +15550001111: Trip assigned",
      "Email to luke@kosyachts.com: Payment received: KOS-1007",
      "Payment received: $519.95 by card",
    ]);
  });
});

describe("isFromOldApp", () => {
  it("knows the old app's rows by type, data and suffix", () => {
    expect(isFromOldApp(row({ at: "2026-10-01T00:00:00Z", type: "trip.migrated" }))).toBe(true);
    expect(isFromOldApp(row({ at: "2026-10-01T00:00:00Z", type: "note.added", data: OLD }))).toBe(
      true
    );
    expect(
      isFromOldApp(
        row({
          at: "2026-10-01T00:00:00Z",
          type: "trip.stage_changed",
          summary: "Quoted → Reserved",
        })
      )
    ).toBe(false);
    expect(
      isFromOldApp(row({ at: "2026-10-01T00:00:00Z", kind: "message", type: "lead.created" }))
    ).toBe(false);
  });
});
