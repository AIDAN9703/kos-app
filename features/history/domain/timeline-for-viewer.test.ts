import { describe, expect, it } from "vitest";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { MoneyLens } from "@/shared/lib/auth/money-access";
import { timelineForViewer } from "./timeline-for-viewer";

const AT = new Date("2026-11-07T15:00:00Z");

function event(type: string, summary: string, over: Partial<TimelineItem> = {}): TimelineItem {
  return {
    id: `${type}:${summary}`,
    at: AT,
    kind: "event",
    type,
    summary,
    content: null,
    actorName: "Robin",
    actorKind: "STAFF",
    data: { amountCents: 99_999, before: { x: 1 } },
    ...over,
  };
}

function message(template: string, summary: string): TimelineItem {
  return {
    id: `${template}:${summary}`,
    at: AT,
    kind: "message",
    type: template,
    summary,
    content: null,
    actorName: null,
    data: { channel: "EMAIL", template, to: "sam@bayview.example", subject: "S", attempts: 1 },
    messageStatus: "SENT",
  };
}

/** An admin: the economics, payouts and commissions; a super admin has the company's too. */
const ADMIN: MoneyLens = { economics: true, payouts: true, commissions: true, company: false };
const SUPER: MoneyLens = { ...ADMIN, company: true };
/** Operations, a broker, or an admin looking through the broker portal. */
const NONE: MoneyLens = { economics: false, payouts: false, commissions: false, company: false };

// The lines a money-free viewer reads: none carries KOS's money.
const open = [
  event(EVENT_TYPES.TRIP_CREATED, "Trip created (Kismet)"),
  event(EVENT_TYPES.PRICED, "Price: $1,800.00 → $2,080.00"),
  event(EVENT_TYPES.PAYMENT_RECEIVED, "Payment received: $1,040.00 by card", {
    data: { paymentId: "p1", stripeFeeCents: 3_046 },
  }),
  event(EVENT_TYPES.OWNER_PAY_SET, "Owner pay set for Kismet", {
    content: "Agreed $1,500 by phone",
  }),
  event(EVENT_TYPES.COSTS_CHANGED, "Trip costs updated"),
  event(EVENT_TYPES.CAPTAIN_ASSIGNED, "Captain: Sam"),
  event(EVENT_TYPES.NOTE_ADDED, "Note added", { content: "Guest wants a cake" }),
  event(EVENT_TYPES.OWNER_MEMBER_INVITED, "Invited sam@owners.test as a Manager"),
  event(EVENT_TYPES.ROLES_CHANGED, "Roles: Admin"),
  event(EVENT_TYPES.BOAT_SETTINGS_CHANGED, "Calendar import added: Boatsetter"),
  event(EVENT_TYPES.BOAT_OWNER_LISTING_CHANGED, "The owner changed the photos on Kismet"),
  event("booking.updated", "Updated: guest_count"),
  event("legacy.status_changed", "Status PROPOSED → BOOKED (before the rebuild)"),
  message("guest.payment_receipt", "Email to maria@example.com: Payment received — KOS-1042"),
  message("owner.new_booking", "Email to sam@bayview.example: Booked: Kismet, Sat, Nov 7"),
];

// The lines that carry KOS's money: never read without the permission behind them.
const hidden = [
  event(EVENT_TYPES.PAYOUT_RECORDED, "Zelle payout recorded: $1,200.00"),
  event(EVENT_TYPES.PAY_RELEASED, "Owner pay released: $1,200.00"),
  event(EVENT_TYPES.PAYOUT_DETAILS_CHANGED, "Zelle changed to sam@zelle.example"),
  event(EVENT_TYPES.PAYOUT_ACCOUNT_APPROVED, "Bank ending 6789 approved"),
  event(EVENT_TYPES.BROKER_CHANGED, "Broker changed on Ana Ruiz: rate set to 15%"),
  event(EVENT_TYPES.COMMISSION_COMPUTED, "Commission for Ana: 15% of the trip price", {
    data: { brokerId: "b-ana" },
  }),
  event(EVENT_TYPES.BOAT_RATES_CHANGED, "Guest prices on Kismet moved with the markup (25%)"),
  event(EVENT_TYPES.BOAT_OWNER_RATES_CHANGED, "The owner changed the net rates on Kismet"),
  event(
    EVENT_TYPES.BOAT_SETTINGS_CHANGED,
    "Booking settings changed on Kismet: markup, turnaround"
  ),
  event(EVENT_TYPES.SETTINGS_CHANGED, "Settings changed: default markup 20% → 25%"),
  event(EVENT_TYPES.COMPANY_ENTRY_ADDED, "Overhead added: $400.00 insurance"),
  event("trip.brought_by_set", "Brought in by Ana Ruiz"),
  event("booking.financials_captured", "Financials captured: sent to owner $1,500"),
  event("trip.something_new", "A type nobody has listed yet: $10.00"),
  message("owner.paid", "Email to sam@bayview.example: KOS Yachts sent you $1,200.00"),
  message("owner.monthly_statement", "Email to sam@bayview.example: Your KOS Yachts statement"),
  message("owner.payout_details_changed", "Email to sam@bayview.example: Payout details changed"),
  message("team.alert", "Email to team@kos.test: Owner overpaid by $250.00"),
  message("lead.old_template", "Email to maria@example.com: something"),
];

const ids = (items: TimelineItem[]) => items.map((i) => i.id);

describe("a timeline for a viewer with the money permissions an admin holds", () => {
  it("is the timeline as it is, data and all", () => {
    const all = [...open, ...hidden];
    const out = timelineForViewer(all, ADMIN);
    expect(out).toEqual(all.filter((i) => !i.type.startsWith("company.")));
    expect(out.find((i) => i.type === EVENT_TYPES.PAYMENT_RECEIVED)?.data).toEqual({
      paymentId: "p1",
      stripeFeeCents: 3_046,
    });
  });

  it("keeps the company's own money for company:view (super admins)", () => {
    expect(ids(timelineForViewer(hidden, SUPER))).toEqual(ids(hidden));
    expect(ids(timelineForViewer(hidden, ADMIN))).not.toContain(
      `${EVENT_TYPES.COMPANY_ENTRY_ADDED}:Overhead added: $400.00 insurance`
    );
  });
});

describe("a timeline for a viewer without the money permissions (Operations, a broker)", () => {
  const out = timelineForViewer([...open, ...hidden], NONE);

  it("is built from the allow-list: the open lines stay, in order, and no other", () => {
    expect(ids(out)).toEqual(ids(open));
  });

  it("drops owner pay, payout details, commissions, rates, markup and company money", () => {
    for (const item of hidden) expect(ids(out), item.type).not.toContain(item.id);
    const text = JSON.stringify(out);
    for (const word of ["1,200", "sam@zelle", "6789", "15%", "25%", "400.00", "Ana Ruiz"]) {
      expect(text).not.toContain(word);
    }
  });

  it("carries no raw data, and no owner-pay note", () => {
    for (const item of out) {
      expect(item.data, item.id).toEqual(item.kind === "message" ? { channel: "EMAIL" } : null);
    }
    expect(JSON.stringify(out)).not.toContain("3046");
    expect(out.find((i) => i.type === EVENT_TYPES.OWNER_PAY_SET)?.content).toBeNull();
    expect(out.find((i) => i.type === EVENT_TYPES.NOTE_ADDED)?.content).toBe("Guest wants a cake");
  });

  it("keeps the guest's side of money: the price and what they paid", () => {
    expect(out.map((i) => i.summary)).toEqual(
      expect.arrayContaining([
        "Price: $1,800.00 → $2,080.00",
        "Payment received: $1,040.00 by card",
      ])
    );
  });

  it("reads a message to an owner as its template's label, not its subject", () => {
    expect(out.find((i) => i.type === "owner.new_booking")?.summary).toBe(
      "Email to sam@bayview.example: Booked"
    );
    // A guest's message keeps its subject.
    expect(out.find((i) => i.type === "guest.payment_receipt")?.summary).toBe(
      "Email to maria@example.com: Payment received — KOS-1042"
    );
  });
});

describe("an owner's own words", () => {
  const yes = event(EVENT_TYPES.OWNER_CONFIRMED, "Bayview said yes by text", {
    content: "Yes, if it's $1,500 net. Captain Sam at the dock at 9.",
  });
  const priceNo = event(
    EVENT_TYPES.OWNER_DECLINED,
    "Bayview can't do it: Not at this price (by text)",
    {
      content: "I'd need $2,400 for a Saturday",
    }
  );
  const otherNo = event(
    EVENT_TYPES.OWNER_DECLINED,
    "Bayview can't do it: Booked elsewhere (by text)",
    {
      content: "Booked elsewhere, Sunday is open at $1,900",
    }
  );
  const problem = event(EVENT_TYPES.OWNER_REPORTED_PROBLEM, "Bayview reported a problem", {
    content: "The generator is out, $600 to fix",
  });
  const lines = [yes, priceNo, otherNo, problem];
  const contentOf = (out: TimelineItem[], id: string) => out.find((i) => i.id === id)?.content;

  it("reach a viewer without the economics with no figure in them", () => {
    const out = timelineForViewer(lines, NONE);
    expect(ids(out)).toEqual(ids(lines));
    expect(contentOf(out, yes.id)).toBe(
      "Yes, if it's an amount net. Captain Sam at the dock at 9."
    );
    expect(contentOf(out, otherNo.id)).toBe("Booked elsewhere, Sunday is open at an amount");
    expect(contentOf(out, problem.id)).toBe("The generator is out, an amount to fix");
    expect(JSON.stringify(out)).not.toContain("$");
  });

  it("leave out a no for the price: what the owner wants paid is owner pay", () => {
    const out = timelineForViewer(lines, NONE);
    expect(contentOf(out, priceNo.id)).toBeNull();
    expect(out.find((i) => i.id === priceNo.id)?.summary).toBe(priceNo.summary);
  });

  it("stay as written for a viewer with the economics", () => {
    for (const lens of [ADMIN, { ...NONE, economics: true }]) {
      const out = timelineForViewer(lines, lens);
      expect(lines.map((l) => contentOf(out, l.id))).toEqual(lines.map((l) => l.content));
    }
  });
});

describe("a viewer with some of the money permissions", () => {
  it("with payout:view alone reads payout details, but not owner pay (it's economics too)", () => {
    const out = timelineForViewer(hidden, { ...NONE, payouts: true });
    expect(out.map((i) => i.type)).toEqual([
      EVENT_TYPES.PAYOUT_DETAILS_CHANGED,
      EVENT_TYPES.PAYOUT_ACCOUNT_APPROVED,
      "owner.payout_details_changed",
    ]);
    // Still not the whole timeline: the owner email reads as its label, the data goes.
    expect(out[2]).toMatchObject({
      summary: "Email to sam@bayview.example: Payout details changed",
      data: { channel: "EMAIL" },
    });
  });

  it("with the economics reads owner pay only with payout:view as well", () => {
    const out = timelineForViewer(hidden, { ...NONE, economics: true });
    expect(out.map((i) => i.type)).toEqual([
      EVENT_TYPES.BOAT_RATES_CHANGED,
      EVENT_TYPES.BOAT_OWNER_RATES_CHANGED,
      EVENT_TYPES.BOAT_SETTINGS_CHANGED,
      "booking.financials_captured",
    ]);
  });
});

describe("a broker on the trip they brought in", () => {
  const theirs = event(
    EVENT_TYPES.COMMISSION_COMPUTED,
    "Commission for Bo: 10% of the trip price",
    {
      data: { brokerId: "b-bo" },
    }
  );
  const another = event(
    EVENT_TYPES.COMMISSION_COMPUTED,
    "Commission for Ana: 15% of the trip price",
    {
      data: { brokerId: "b-ana" },
    }
  );

  it("reads their own commission and no one else's", () => {
    const out = timelineForViewer([theirs, another], NONE, { ownBrokerId: "b-bo" });
    expect(out.map((i) => i.summary)).toEqual(["Commission for Bo: 10% of the trip price"]);
    expect(out[0].data).toBeNull();
  });

  it("reads none without a broker record of their own", () => {
    expect(timelineForViewer([theirs, another], NONE)).toEqual([]);
    expect(timelineForViewer([theirs, another], NONE, { ownBrokerId: null })).toEqual([]);
  });
});
