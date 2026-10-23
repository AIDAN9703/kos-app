import { describe, expect, it } from "vitest";
import type { TripEmailData } from "@/features/trips/trip-email.types";
import type { TripMoney } from "@/shared/money";
import { draftToText, type EmailDraft } from "./draft";
import {
  isTemplateName,
  renderEmail,
  renderSms,
  TEMPLATE_NAMES,
  type TemplateData,
  type TemplateName,
} from "./index";
import { draftToHtml, escapeHtml } from "./layout";

function money(over: Partial<TripMoney> = {}): TripMoney {
  return {
    totalCents: 208_000,
    feeCents: 8_000,
    receivedCents: 104_000,
    refundedCents: 0,
    paidCents: 104_000,
    clearingCents: 0,
    balanceCents: 104_000,
    refundDueCents: 0,
    depositCents: 104_000,
    dueDate: "2026-10-30",
    requiredToReserveCents: 104_000,
    status: "DEPOSIT_PAID",
    overdue: false,
    disputed: false,
    options: [{ option: "BALANCE", amountCents: 104_000 }],
    ...over,
  };
}

function trip(over: Partial<TripEmailData> = {}): TripEmailData {
  return {
    tripId: "trip-1",
    tripRef: "KOS-1042",
    customerName: "Maria Lopez",
    customerEmail: "maria@example.com",
    customerPhone: "+13055550100",
    tripUrl: "https://kos.test/profile/trips/trip-1",
    boats: [
      {
        tripBoatId: "tb-1",
        name: "Azimut 60",
        localWhen: "Sat, Nov 7 · 10:00 AM – 2:00 PM",
        dockInfo: "Miami Beach Marina, slip 12",
        pickupLocation: null,
        guestCount: 8,
      },
    ],
    lines: [
      { label: "Charter, 4 hours", amountCents: 200_000 },
      { label: "Service fee", amountCents: 8_000 },
    ],
    money: money(),
    occasion: null,
    timezone: "America/New_York",
    ...over,
  };
}

/** One payload per template: every template must render, as an email and a text. */
const SAMPLES: { [K in TemplateName]: TemplateData[K] } = {
  "guest.inquiry_received": {
    name: "Maria Lopez",
    boatName: "Azimut 60",
    preferredDate: "2026-11-07",
    replyWithinHours: 24,
  },
  "guest.request_received": { trip: trip() },
  "guest.trip_link": {
    trip: trip({
      money: money({
        paidCents: 0,
        receivedCents: 0,
        balanceCents: 0,
        status: "UNPAID",
        options: [
          { option: "DEPOSIT", amountCents: 104_000 },
          { option: "FULL", amountCents: 208_000 },
        ],
      }),
    }),
    holdExpiresAt: "2026-10-24T22:00:00.000Z",
    tripUrl: "https://kos.test/profile/trips/trip-1",
  },
  "guest.payment_receipt": {
    trip: trip(),
    receipt: {
      paidTodayCents: 104_000,
      paidTotalCents: 104_000,
      leftCents: 104_000,
      dueDate: "2026-10-30",
      status: "DEPOSIT_PAID",
      lines: [
        { label: "Charter, 4 hours", amountCents: 200_000 },
        { label: "Service fee", amountCents: 8_000 },
      ],
    },
  },
  "guest.payment_clearing": { trip: trip(), amountCents: 104_000 },
  "guest.payment_failed": { trip: trip(), amountCents: 104_000 },
  "guest.trip_confirmed": { trip: trip() },
  "guest.balance_changed": { trip: trip(), totalBeforeCents: 190_000 },
  "guest.balance_reminder": { trip: trip(), dueDate: "2026-10-30" },
  "guest.balance_due": { trip: trip(), dueDate: "2026-10-30" },
  "guest.trip_details": { trip: trip(), tripBoatId: "tb-1" },
  "guest.thank_you": { trip: trip(), reviewUrl: "https://g.page/kos/review" },
  "guest.trip_cancelled": { trip: trip(), reason: "WEATHER" },
  "guest.refund_issued": { trip: trip(), amountCents: 50_000, method: "CARD" },
  "guest.account_invite": {
    name: "Maria Lopez",
    email: "maria@example.com",
    signInUrl: "https://kos.test/sign-in",
    tripRef: "KOS-1042",
  },
  "auth.sign_in_code": { code: "482913", expiresInMinutes: 10 },
  "auth.verify_email": { name: "Maria", url: "https://kos.test/verify?token=abc" },
  "auth.reset_password": { name: "Maria", url: "https://kos.test/reset?token=abc" },
  "auth.change_email": {
    name: "Maria",
    newEmail: "new@example.com",
    url: "https://kos.test/change",
  },
  "owner.paid": {
    ownerName: "Sam Rivera",
    method: "STRIPE",
    totalCents: 160_000,
    payouts: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-11-07", amountCents: 160_000 },
    ],
    earningsUrl: "https://kos.test/owner/earnings",
  },
  "owner.invite": {
    accountName: "Rivera Yachts",
    invitedBy: "Sam Rivera",
    role: "MANAGER",
    acceptUrl: "https://kos.test/owner-invite/tok",
    expiresAt: "2026-10-29T15:00:00.000Z",
  },
  "owner.insurance_expiring": {
    boatName: "Azimut 60",
    expiry: "2026-11-15",
    audience: "owner",
    boatUrl: null,
  },
  "owner.monthly_statement": {
    ownerName: "Sam Rivera",
    month: "2026-10",
    trips: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-10-07", amountCents: 160_000 },
    ],
    ownerPayCents: 160_000,
    paidCents: 100_000,
    owedCents: 60_000,
    payouts: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-10-08", amountCents: 100_000 },
    ],
  },
  "team.alert": {
    kind: "payment",
    subject: "Payment received: KOS-1042",
    heading: "Maria paid $1,040.00",
    lines: [
      { label: "Trip", value: "KOS-1042" },
      { label: "Empty", value: null },
    ],
    note: "Confirm the boat with the owner.",
    link: "https://kos.test/admin/trips/trip-1",
  },
};

describe("every template", () => {
  it.each(TEMPLATE_NAMES)("%s renders an email and a text", (name) => {
    const data = SAMPLES[name] as TemplateData[typeof name];
    const email = renderEmail(name, data);
    expect(email.subject.length).toBeGreaterThan(0);
    expect(email.previewText.length).toBeGreaterThan(0);
    expect(email.text.length).toBeGreaterThan(20);
    expect(email.html).toMatch(/^<!DOCTYPE html>/);
    expect(email.text).not.toMatch(/undefined|NaN|\[object/);
    expect(email.html).not.toMatch(/undefined|NaN|\[object/);
    const sms = renderSms(name, data);
    expect(sms.length).toBeGreaterThan(10);
    expect(sms).not.toMatch(/undefined|NaN|\[object/);
  });

  it("covers the whole TemplateName list", () => {
    expect(TEMPLATE_NAMES.sort()).toEqual((Object.keys(SAMPLES) as TemplateName[]).sort());
    expect(isTemplateName("guest.payment_receipt")).toBe(true);
    expect(isTemplateName("guest.nope")).toBe(false);
    expect(isTemplateName("toString")).toBe(false);
  });

  it("renders the same payload after a jsonb round trip (a retry re-renders the stored copy)", () => {
    for (const name of TEMPLATE_NAMES) {
      const data = SAMPLES[name] as TemplateData[typeof name];
      const stored = JSON.parse(JSON.stringify(data)) as TemplateData[typeof name];
      expect(renderEmail(name, stored)).toEqual(renderEmail(name, data));
    }
  });
});

describe("what the templates must say", () => {
  it("a receipt says paid today, paid in total, what's left and the due date (rule 8.6)", () => {
    const { text } = renderEmail("guest.payment_receipt", SAMPLES["guest.payment_receipt"]);
    expect(text).toContain("Paid today: $1,040.00");
    expect(text).toContain("Paid in total: $1,040.00");
    expect(text).toContain("Left to pay: $1,040.00");
    expect(text).toContain("Due by: Friday, October 30");
  });

  it("a receipt paid in full has no due date", () => {
    const { text } = renderEmail("guest.payment_receipt", {
      ...SAMPLES["guest.payment_receipt"],
      receipt: {
        ...SAMPLES["guest.payment_receipt"].receipt,
        paidTotalCents: 208_000,
        leftCents: 0,
        dueDate: null,
      },
    });
    expect(text).toContain("Left to pay: $0.00");
    expect(text).toContain("paid in full");
    expect(text).not.toContain("Due by");
  });

  it("prices show the full price with the Service fee line (rules 4.1, 4.2)", () => {
    const { text } = renderEmail("guest.trip_link", SAMPLES["guest.trip_link"]);
    expect(text).toContain("Service fee: $80.00");
    expect(text).toContain("Total: $2,080.00");
    expect(text).not.toMatch(/processing fee|card fee/i);
    expect(text).toContain(
      "Pay the $1,040.00 deposit, or the full $2,080.00, to reserve your date."
    );
    expect(text).toContain("We're holding your date until Sat, Oct 24 at 6:00 PM EDT.");
  });

  it("trip details say where, when, what to bring, and that gratuity isn't included (rules 14, 4.3)", () => {
    const { text } = renderEmail("guest.trip_details", SAMPLES["guest.trip_details"]);
    expect(text).toContain("When: Sat, Nov 7 · 10:00 AM – 2:00 PM");
    expect(text).toContain("Where: Miami Beach Marina, slip 12");
    expect(text).toContain("What to bring");
    expect(text).toContain("Gratuity isn't included in your price");
    expect(renderSms("guest.trip_details", SAMPLES["guest.trip_details"])).toContain(
      "Gratuity isn't included"
    );
  });

  it("trip details pick their boat by trip boat id, never by position", () => {
    const party = trip({
      boats: [
        { ...trip().boats[0], tripBoatId: "tb-1", name: "Azimut 60" },
        { ...trip().boats[0], tripBoatId: "tb-2", name: "Pershing 70", dockInfo: "Pier 5" },
      ],
    });
    const { subject, text } = renderEmail("guest.trip_details", {
      trip: party,
      tripBoatId: "tb-2",
    });
    expect(subject).toBe("Your trip details — Pershing 70");
    expect(text).toContain("Where: Pier 5");
  });

  it("the cancellation says why", () => {
    expect(renderEmail("guest.trip_cancelled", SAMPLES["guest.trip_cancelled"]).text).toContain(
      "is cancelled because of the weather."
    );
  });

  it("the account setup variant of the reset email keeps today's invitation copy", () => {
    const setup = renderEmail("auth.reset_password", {
      ...SAMPLES["auth.reset_password"],
      accountSetup: true,
    });
    expect(setup.subject).toBe("Set up your KOS Yachts account");
    expect(renderEmail("auth.reset_password", SAMPLES["auth.reset_password"]).subject).toBe(
      "Reset your password — KOS Yachts"
    );
  });

  it("a team alert skips empty lines and links to admin", () => {
    const { text, html } = renderEmail("team.alert", SAMPLES["team.alert"]);
    expect(text).toContain("Trip: KOS-1042");
    expect(text).not.toContain("Empty");
    expect(text).toContain("Open in admin: https://kos.test/admin/trips/trip-1");
    expect(html).toContain('href="https://kos.test/admin/trips/trip-1"');
  });

  it("the team copy of the insurance reminder uses the team layout", () => {
    const team = renderEmail("owner.insurance_expiring", {
      ...SAMPLES["owner.insurance_expiring"],
      audience: "team",
    });
    expect(team.subject).toBe("Insurance expiring: Azimut 60");
    expect(team.text).not.toContain("Hi ");
  });
});

describe("the HTML layout", () => {
  const draft = (over: Partial<EmailDraft>): EmailDraft => ({
    subject: "S",
    previewText: "P",
    layout: "brand",
    greeting: "Hi <b>",
    blocks: [],
    signOff: null,
    footer: "none",
    ...over,
  });

  it("escapes every value", () => {
    const html = draftToHtml(
      draft({ blocks: [{ kind: "rows", title: "T", rows: [{ label: "<x>", value: `"&'` }] }] })
    );
    expect(html).toContain("Hi &lt;b&gt;");
    expect(html).toContain("&lt;x&gt;");
    expect(html).toContain("&quot;&amp;&#39;");
    expect(escapeHtml("<a href='x'>")).toBe("&lt;a href=&#39;x&#39;&gt;");
  });

  it("only links http, https and mailto", () => {
    const bad = draftToHtml(
      draft({ blocks: [{ kind: "action", label: "Go", url: "javascript:alert(1)" }] })
    );
    expect(bad).not.toContain("href=");
    const good = draftToHtml(
      draft({ blocks: [{ kind: "action", label: "Go", url: "https://kos.test" }] })
    );
    expect(good).toContain('href="https://kos.test"');
  });

  it("the text body lists rows, lists and the button link", () => {
    const text = draftToText(
      draft({
        greeting: "Hi Maria,",
        blocks: [
          { kind: "paragraph", text: "Hello." },
          { kind: "list", title: "Next", items: ["One", "Two"] },
          { kind: "action", label: "Open", url: "https://kos.test" },
        ],
        signOff: "Warm regards,",
        footer: "contact",
      })
    );
    expect(text).toBe(
      "Hi Maria,\n\nHello.\n\nNext\n- One\n- Two\n\nOpen: https://kos.test\n\nWarm regards,\nKOS Yachts\n\n" +
        "Questions? Reply to this email, write to contact@kosyachts.com, or call or text (305) 521-8877.\n"
    );
  });
});
