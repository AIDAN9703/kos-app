import { WELCOME_WORDS } from "@/features/marketing/domain/welcome-email";
import { describe, expect, it } from "vitest";
import type { Role } from "@/shared/lib/auth/permissions";
import { draftToText, type EmailDraft } from "./draft";
import { gsmSafe } from "@/shared/domain/sms";
import { lineLabel } from "./format";
import {
  isTemplateName,
  renderEmail,
  renderSms,
  type TemplateData,
  type TemplateName,
} from "./index";
import { draftToHtml, escapeHtml } from "./layout";
import { ALL_SAMPLES, PARTY_TRIP, sampleCharter, sampleTrip, SAMPLES, VARIANTS } from "./samples";

/** The text a reader sees in the HTML: no head, no tags, entities decoded, spaces collapsed. */
function visibleText(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#847;|&zwnj;|&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** GSM 03.38: the basic alphabet and its extension table. */
const GSM_7 =
  /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;

const run = (s: { name: TemplateName; data: unknown }) => ({
  email: renderEmail(s.name, s.data as TemplateData[typeof s.name]),
  sms: renderSms(s.name, s.data as TemplateData[typeof s.name]),
});

const isTeamMail = (s: { name: TemplateName; data: unknown }) =>
  s.name === "team.alert" ||
  (s.name === "owner.insurance_expiring" &&
    (s.data as TemplateData["owner.insurance_expiring"]).audience === "team");

/** Laid out as a campaign, with why they got it and an Unsubscribe link at its foot. */
const isMarketingMail = (s: { name: TemplateName }) => s.name === "guest.welcome";

const title = (s: { name: string; label: string }) => `${s.name} (${s.label})`;

describe("every template", () => {
  // SAMPLES' type needs a sample for every template name.
  it("has a sample, and the name check knows the list", () => {
    for (const name of Object.keys(SAMPLES)) expect(isTemplateName(name)).toBe(true);
    expect(isTemplateName("guest.payment_receipt")).toBe(true);
    expect(isTemplateName("guest.nope")).toBe(false);
    expect(isTemplateName("toString")).toBe(false);
  });

  it.each(ALL_SAMPLES.map((s) => [title(s), s] as const))(
    "%s renders a branded email, its text body and a text message",
    (_, s) => {
      const { email, sms } = run(s);
      expect(email.subject.length).toBeGreaterThan(0);
      expect(email.previewText.length).toBeGreaterThan(0);
      expect(email.text.length).toBeGreaterThan(20);
      expect(email.html).toMatch(/^<!DOCTYPE html>/);
      expect(email.html).toContain(`<title>${escapeHtml(email.subject)}</title>`);
      // The preview line is the hidden first text of the body.
      expect(email.html).toContain(`mso-hide:all;">${escapeHtml(email.previewText)}`);
      for (const out of [email.subject, email.previewText, email.text, email.html, sms]) {
        expect(out).not.toMatch(/undefined|NaN|\[object|\bnull\b/);
      }
      expect(sms.length).toBeGreaterThan(10);
      expect(sms).toMatch(GSM_7);
    }
  );

  it.each(ALL_SAMPLES.map((s) => [title(s), s] as const))(
    "%s says the same in the HTML as in the text body",
    (_, s) => {
      const { email } = run(s);
      const seen = visibleText(email.html);
      const words = email.text
        .split(/\s+/)
        .filter((w) => !/^https?:/.test(w))
        .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
        .filter(Boolean);
      for (const word of words) expect(seen).toContain(word);
    }
  );

  it("renders the same after the jsonb round trip a stored message takes (a retry)", () => {
    for (const s of ALL_SAMPLES) {
      const stored = JSON.parse(JSON.stringify(s.data)) as unknown;
      expect(run({ name: s.name, data: stored }), title(s)).toEqual(run(s));
    }
  });

  it("brand mail is laid out with the logo and the contact footer; team mail isn't", () => {
    for (const s of ALL_SAMPLES) {
      const { email } = run(s);
      if (isTeamMail(s)) {
        // "KOS admin" over the heading, unless the alert says otherwise (a login's old address).
        const eyebrow =
          s.name === "team.alert" ? (s.data as TemplateData["team.alert"]).eyebrow : undefined;
        expect(email.html, title(s)).toContain(eyebrow ?? "KOS admin");
        expect(email.html, title(s)).not.toContain("transparent-logo.png");
        expect(email.text, title(s)).not.toContain("contact@kosyachts.com");
      } else {
        expect(email.html, title(s)).toContain(
          "https://www.kosyachts.com/icons/transparent-logo.png"
        );
        if (isMarketingMail(s)) continue;
        expect(email.text, title(s)).toContain(
          "Questions? Reply to this email, write to contact@kosyachts.com, or call or text (305) 521-8877."
        );
      }
    }
  });

  it('says "KOS Yachts", never a bare "KOS", to guests, owners and account holders', () => {
    for (const s of ALL_SAMPLES.filter((x) => !isTeamMail(x))) {
      const { email, sms } = run(s);
      for (const out of [email.subject, email.previewText, email.text, sms]) {
        expect(out, title(s)).not.toMatch(/\bKOS\b(?! Yachts|-\d)/);
      }
    }
  });

  it("calls the fee a Service fee everywhere, never a card or processing fee (rule 4.2)", () => {
    for (const s of ALL_SAMPLES) {
      const { email, sms } = run(s);
      for (const out of [email.text, email.html, sms]) {
        expect(out, title(s)).not.toMatch(/processing fee|card fee|convenience fee|surcharge/i);
      }
    }
  });
});

describe("the welcome email (rule 14.6)", () => {
  it("shows the code, and what every marketing email has to: why, the address, Unsubscribe", () => {
    const { email } = run({ name: "guest.welcome", data: SAMPLES["guest.welcome"] });
    expect(email.subject).toBe("Welcome to KOS Yachts");
    for (const body of [email.html, email.text]) {
      for (const part of [
        "Hi Robin",
        "HOLIDAY",
        "10% off the charter",
        "Book by Mon, Jan 4",
        "https://www.kosyachts.com/offer/HOLIDAY",
        "You're getting this because you signed up",
        "1 Test Dock",
        "https://kos.test/unsubscribe/token",
      ]) {
        expect(body.replaceAll("&#39;", "'")).toContain(part);
      }
      // Resend fills placeholders in only for a campaign.
      expect(body).not.toMatch(/\{\{/);
    }
    expect(email.oneClickUnsubscribe).toBe("https://kos.test/api/unsubscribe/token");
  });

  it("goes without a code, and opens the boats instead", () => {
    const plain = VARIANTS.find((v) => v.name === "guest.welcome")!;
    const { text } = run(plain).email;
    expect(text).toContain("Hi there,");
    expect(text).toContain("See the boats: https://www.kosyachts.com/boats/search");
    expect(text).not.toContain("HOLIDAY");
    expect(text).not.toContain("Book by");
  });

  it("says what the team wrote, with their button", () => {
    const words = {
      ...WELCOME_WORDS,
      subject: "Welcome aboard",
      body: "Hello {{first_name}}, see you soon.",
      buttonLabel: "Pick a day",
      buttonUrl: "https://www.kosyachts.com/news",
    };
    const { email } = run({ name: "guest.welcome", data: { ...SAMPLES["guest.welcome"], words } });
    expect(email.subject).toBe("Welcome aboard");
    expect(email.text).toContain("Hello Robin, see you soon.");
    expect(email.text).toContain("Pick a day: https://www.kosyachts.com/news");
    expect(email.text).not.toContain("Thanks for signing up");
  });

  it("is the only email with a mail app's Unsubscribe button", () => {
    const names = ALL_SAMPLES.filter((s) => run(s).email.oneClickUnsubscribe).map((s) => s.name);
    expect(new Set(names)).toEqual(new Set(["guest.welcome"]));
  });
});

describe("what the guest templates must say", () => {
  it("a receipt says paid today, paid in total, what's left and the due date (rule 8.6)", () => {
    const { text } = renderEmail("guest.payment_receipt", SAMPLES["guest.payment_receipt"]);
    expect(text).toContain("Paid today: $1,040.00");
    expect(text).toContain("Paid in total: $1,040.00");
    expect(text).toContain("Left to pay: $1,040.00");
    expect(text).toContain("Due by: Friday, October 30");
    expect(text).toContain("We're confirming your date with the boat");
    expect(renderSms("guest.payment_receipt", SAMPLES["guest.payment_receipt"])).toBe(
      "KOS Yachts: we received $1,040.00 for KOS-1042. Paid in total: $1,040.00. Left to pay: $1,040.00, due Oct 30."
    );
  });

  it("a receipt on a trip the payment confirmed doesn't promise the confirmation again", () => {
    const confirmed = VARIANTS.find(
      (v) => v.name === "guest.payment_receipt" && v.label === "the deposit that confirmed the trip"
    )!;
    const { text } = run(confirmed).email;
    expect(text).toContain("What happens next\n- Your trip is confirmed.");
    expect(text).not.toContain("We're confirming your date with the boat");
    // Rule 8.6 still holds.
    expect(text).toContain("Left to pay: $1,040.00\nDue by: Friday, October 30");
  });

  it("a receipt below the deposit says what's left to reserve, and promises no confirmation", () => {
    const below = VARIANTS.find(
      (v) => v.name === "guest.payment_receipt" && v.label === "below the deposit"
    )!;
    const { email, sms } = run(below);
    expect(email.text).toContain("Your date isn't reserved yet. Pay $540.00 more to reserve it.");
    expect(email.text).toContain("What happens next\n- Pay $540.00 more to reserve your date.");
    expect(email.text).toContain("Pay from your trip: https://kos.test/profile/trips/trip-1");
    expect(email.text).not.toContain("We're confirming your date with the boat");
    expect(email.text).not.toContain("The remaining");
    // Rule 8.6 still holds: what's left and when it's due.
    expect(email.text).toContain("Left to pay: $1,580.00\nDue by: Friday, October 30");
    expect(sms).toBe(
      "KOS Yachts: we received $500.00 for KOS-1042. Paid in total: $500.00. Pay $540.00 more to reserve your date. https://kos.test/profile/trips/trip-1"
    );
  });

  it("a receipt on a Quoted trip from the due date asks for the rest of the price", () => {
    const below = VARIANTS.find(
      (v) => v.name === "guest.payment_receipt" && v.label === "below the deposit"
    )!;
    const data = below.data as TemplateData["guest.payment_receipt"];
    const { text } = renderEmail("guest.payment_receipt", {
      ...data,
      trip: {
        ...data.trip,
        money: {
          ...data.trip.money,
          requiredToReserveCents: 208_000,
          options: [{ option: "FULL", amountCents: 158_000 }],
        },
      },
    });
    expect(text).toContain("Pay $1,580.00 more to reserve it.");
  });

  it("a paid trip whose date was taken isn't asked for more to reserve", () => {
    const { text } = renderEmail("guest.payment_receipt", {
      ...SAMPLES["guest.payment_receipt"],
      trip: sampleTrip({
        money: { ...SAMPLES["guest.payment_receipt"].trip.money, options: [] },
      }),
    });
    expect(text).not.toContain("more to reserve");
    // Quoted with the deposit paid offers only the full price: still nothing more to reserve.
    const quoted = renderEmail("guest.payment_receipt", {
      ...SAMPLES["guest.payment_receipt"],
      trip: sampleTrip({
        money: {
          ...SAMPLES["guest.payment_receipt"].trip.money,
          options: [{ option: "FULL", amountCents: 104_000 }],
        },
      }),
    });
    expect(quoted.text).not.toContain("more to reserve");
    expect(quoted.text).toContain("The remaining $1,040.00 is due by Friday, October 30.");
  });

  it("a receipt while a bank payment that covers the rest is clearing names no due date and asks for nothing", () => {
    // KOS-1054: money recorded by hand while the guest's bank payment cleared.
    const sample = SAMPLES["guest.payment_receipt"];
    const data = {
      ...sample,
      trip: sampleTrip({ money: { ...sample.trip.money, clearingCents: 104_000, options: [] } }),
    };
    const { text } = renderEmail("guest.payment_receipt", data);
    expect(text).toContain("Left to pay: $1,040.00");
    expect(text).toContain("Bank payment clearing: $1,040.00");
    expect(text).toContain(
      "Your bank payment of $1,040.00 is still clearing, so there's nothing more to pay now."
    );
    expect(text).not.toContain("Due by");
    expect(text).not.toContain("You can pay it anytime");
    expect(renderSms("guest.payment_receipt", data)).toBe(
      "KOS Yachts: we received $1,040.00 for KOS-1042. Paid in total: $1,040.00. Your bank payment is still clearing: nothing more to pay now."
    );
  });

  it("a receipt while a bank payment covers part of what's left asks only for the rest, with nothing to pay online meanwhile", () => {
    const sample = SAMPLES["guest.payment_receipt"];
    const data = {
      ...sample,
      trip: sampleTrip({ money: { ...sample.trip.money, clearingCents: 50_000, options: [] } }),
    };
    const { text } = renderEmail("guest.payment_receipt", data);
    expect(text).toContain(
      "Your bank payment of $500.00 is still clearing. The remaining $540.00 is due by Friday, October 30."
    );
    expect(text).toContain(
      "Left to pay: $1,040.00\nBank payment clearing: $500.00\nTo pay after it clears: $540.00\nDue by: Friday, October 30"
    );
    expect(text).not.toContain("You can pay it anytime");
    expect(renderSms("guest.payment_receipt", data)).toBe(
      "KOS Yachts: we received $1,040.00 for KOS-1042. Paid in total: $1,040.00. $500.00 is still clearing. To pay after it clears: $540.00, due Oct 30."
    );
    // Nothing clearing: as before.
    expect(renderSms("guest.payment_receipt", sample)).toBe(
      "KOS Yachts: we received $1,040.00 for KOS-1042. Paid in total: $1,040.00. Left to pay: $1,040.00, due Oct 30."
    );
  });

  it.each(["guest.balance_reminder", "guest.balance_due"] as const)(
    "%s asks for the whole balance with a Pay button, or for the rest with none while a bank payment clears for part",
    (name) => {
      const due = name === "guest.balance_due" ? "is due today" : "is due Oct 30";
      const whole = renderEmail(name, SAMPLES[name]);
      expect(whole.text).toContain("he remaining $1,040.00 for your trip on Azimut 60");
      expect(whole.text).toContain("Pay the balance: https://kos.test/profile/trips/trip-1");
      expect(whole.text).not.toContain("clearing");
      expect(renderSms(name, SAMPLES[name])).toBe(
        `KOS Yachts: $1,040.00 for KOS-1042 ${due}. Pay here: https://kos.test/profile/trips/trip-1`
      );

      const part = { ...SAMPLES[name], trip: clearingTrip(50_000) };
      const { text } = renderEmail(name, part);
      expect(text).toContain("he remaining $540.00 for your trip on Azimut 60");
      expect(text).toContain(
        "That's after your bank payment of $500.00, which is still clearing. You can pay the rest from your trip page once it lands."
      );
      expect(text).toContain(
        "Left to pay: $1,040.00\nBank payment clearing: $500.00\nTo pay after it clears: $540.00\nDue by: Friday, October 30"
      );
      expect(text).toContain("View your trip: https://kos.test/profile/trips/trip-1");
      expect(text).not.toContain("Pay the balance");
      expect(renderSms(name, part)).toBe(
        `KOS Yachts: $540.00 for KOS-1042 ${due}. Details: https://kos.test/profile/trips/trip-1`
      );
    }
  );

  it("a refund email while a bank payment covers part of what's left says so beside the due date", () => {
    const sample = SAMPLES["guest.refund_issued"];
    const { text } = renderEmail("guest.refund_issued", {
      ...sample,
      trip: sampleTrip({ money: { ...sampleTrip().money, clearingCents: 50_000, options: [] } }),
    });
    expect(text).toContain(
      "Left to pay: $1,040.00\nBank payment clearing: $500.00\nTo pay after it clears: $540.00\nDue by: Friday, October 30"
    );
  });

  /** KOS-1054: a bank payment on its way, and nothing offered to pay meanwhile. */
  const clearingTrip = (clearingCents = 104_000) =>
    sampleTrip({ money: { ...sampleTrip().money, clearingCents, options: [] } });

  it.each([
    { name: "guest.trip_confirmed", data: { trip: clearingTrip() } },
    { name: "guest.balance_changed", data: { trip: clearingTrip(), totalBeforeCents: 190_000 } },
    { name: "guest.trip_details", data: { trip: clearingTrip(), tripBoatId: "tb-1" } },
  ] as const)("$name doesn't ask again for a balance a clearing bank payment covers", (s) => {
    const { text } = run(s).email;
    expect(text).toContain(
      "Your bank payment of $1,040.00 is still clearing, so there's nothing more to pay now."
    );
    expect(text).not.toContain("is due by");
    expect(text).not.toContain("You can pay it anytime");
    expect(text).not.toContain("Due by");
  });

  it("the balance reads as before with no bank payment clearing, and names only the rest when one covers part", () => {
    const due =
      "The remaining $1,040.00 is due by Friday, October 30. You can pay it anytime from your trip page.";
    const { text } = renderEmail("guest.trip_confirmed", SAMPLES["guest.trip_confirmed"]);
    expect(text).toContain(due);
    expect(text).toContain("Left to pay: $1,040.00\nDue by: Friday, October 30");
    expect(text).not.toContain("still clearing");
    // One that covers only part: the rest is due, and nothing can be paid online until it lands.
    const part = renderEmail("guest.trip_confirmed", { trip: clearingTrip(50_000) });
    expect(part.text).toContain(
      "Your bank payment of $500.00 is still clearing. The remaining $540.00 is due by Friday, October 30."
    );
    expect(part.text).toContain(
      "Left to pay: $1,040.00\nBank payment clearing: $500.00\nTo pay after it clears: $540.00\nDue by: Friday, October 30"
    );
    expect(part.text).not.toContain("You can pay it anytime");
    const noDate = clearingTrip(50_000);
    expect(
      renderEmail("guest.trip_confirmed", {
        trip: { ...noDate, money: { ...noDate.money, dueDate: null } },
      }).text
    ).toContain(
      "Your bank payment of $500.00 is still clearing. The remaining $540.00 is due before your trip."
    );
    // More than what's left is clearing: still nothing to ask for.
    expect(renderEmail("guest.trip_confirmed", { trip: clearingTrip(150_000) }).text).toContain(
      "Your bank payment of $1,500.00 is still clearing, so there's nothing more to pay now."
    );
  });

  it("a price change while a bank payment clears has no Pay button, and its text asks for nothing", () => {
    const data = { trip: clearingTrip(), totalBeforeCents: 190_000 };
    const { text } = renderEmail("guest.balance_changed", data);
    expect(text).toContain("View your trip: https://kos.test/profile/trips/trip-1");
    expect(text).not.toContain("Pay the balance");
    expect(renderSms("guest.balance_changed", data)).toBe(
      "KOS Yachts: your trip KOS-1042 was updated. New total $2,080.00. Details: https://kos.test/profile/trips/trip-1"
    );
    // One that covers only part: nothing can be paid online meanwhile either.
    const part = { trip: clearingTrip(50_000), totalBeforeCents: 190_000 };
    expect(renderEmail("guest.balance_changed", part).text).not.toMatch(
      /Pay the (balance|difference)/
    );
    expect(renderSms("guest.balance_changed", part)).not.toMatch(/left to pay|\bpay\b/i);
    // No bank payment clearing: as before.
    expect(renderSms("guest.balance_changed", SAMPLES["guest.balance_changed"])).toBe(
      "KOS Yachts: your trip KOS-1042 was updated. New total $2,080.00, $1,040.00 left to pay: https://kos.test/profile/trips/trip-1"
    );
  });

  it("a failed payment asks the guest to try again from their trip page", () => {
    const data = SAMPLES["guest.payment_failed"];
    const { text } = renderEmail("guest.payment_failed", data);
    expect(text).toContain(
      "Your payment of $1,040.00 for Azimut 60 didn't go through, so nothing was charged.\n\n" +
        "You can try again, or use another way to pay, from your trip page."
    );
    expect(text).toContain("Pay from your trip: https://kos.test/profile/trips/trip-1");
    expect(renderSms("guest.payment_failed", data)).toBe(
      "KOS Yachts: your payment of $1,040.00 for KOS-1042 didn't go through. Try again here: https://kos.test/profile/trips/trip-1"
    );
  });

  it("a failed payment with nothing left to pay asks for nothing", () => {
    // KOS-1054: the balance was taken another way while the bank payment cleared, and then it failed.
    const paidUp = sampleTrip({
      money: {
        ...sampleTrip().money,
        receivedCents: 208_000,
        paidCents: 208_000,
        balanceCents: 0,
        status: "PAID",
        options: [],
      },
    });
    const data = { trip: paidUp, amountCents: 104_000 };
    const { text } = renderEmail("guest.payment_failed", data);
    expect(text).toContain(
      "Your payment of $1,040.00 for Azimut 60 didn't go through, so nothing was charged.\n\n" +
        "There's nothing more to pay on this trip, so you don't need to do anything."
    );
    expect(text).toContain("View your trip: https://kos.test/profile/trips/trip-1");
    expect(text).not.toMatch(/try again|Pay from your trip/i);
    expect(renderSms("guest.payment_failed", data)).toBe(
      "KOS Yachts: your payment of $1,040.00 for KOS-1042 didn't go through. Nothing more is due."
    );
    // Less left than what failed (part of it came another way meanwhile): asked for what's left.
    const partPaid = sampleTrip({
      money: { ...sampleTrip().money, paidCents: 198_025, balanceCents: 9_975 },
    });
    const less = { trip: partPaid, amountCents: 104_000 };
    expect(renderEmail("guest.payment_failed", less).text).toContain(
      "Your payment of $1,040.00 for Azimut 60 didn't go through, so nothing was charged.\n\n" +
        "$99.75 is still left to pay on this trip. You can pay it from your trip page."
    );
    expect(renderEmail("guest.payment_failed", less).text).not.toContain("try again");
    expect(renderEmail("guest.payment_failed", less).text).toContain(
      "Pay from your trip: https://kos.test/profile/trips/trip-1"
    );
    expect(renderSms("guest.payment_failed", less)).toBe(
      "KOS Yachts: your payment of $1,040.00 for KOS-1042 didn't go through. $99.75 is left to pay: https://kos.test/profile/trips/trip-1"
    );
    // Money still owed with nothing offered online just now (a quote that ran out): still asked,
    // never told there's nothing to do.
    const owing = {
      trip: sampleTrip({ money: { ...sampleTrip().money, options: [] } }),
      amountCents: 104_000,
    };
    expect(renderEmail("guest.payment_failed", owing).text).toContain(
      "You can try again, or use another way to pay, from your trip page."
    );
  });

  it("a receipt paid in full has no due date and no 'we check your date'", () => {
    const paid = VARIANTS.find(
      (v) => v.name === "guest.payment_receipt" && v.label === "paid in full"
    )!;
    const { text } = run(paid).email;
    expect(text).toContain("Left to pay: $0.00");
    expect(text).toContain("Your trip is paid in full.");
    expect(text).not.toContain("Due by");
    expect(text).not.toContain("We're confirming your date with the boat");
  });

  it("prices show every line and the full price, with the Service fee in it (rules 4.1, 4.2)", () => {
    const { text } = renderEmail("guest.trip_link", SAMPLES["guest.trip_link"]);
    expect(text).toContain("Charter, 4 hours: $2,000.00\nService fee: $80.00\nTotal: $2,080.00");
    expect(text).toContain(
      "Pay the $1,040.00 deposit, or the full $2,080.00, to reserve your date."
    );
    expect(text).toContain("We're holding your date until Sat, Oct 24 at 6:00 PM EDT.");
  });

  it("a migrated price adjustment reads plainly to the guest", () => {
    const migrated = run(VARIANTS.find((v) => v.label === "a migrated price adjustment")!);
    expect(migrated.email.text).toContain("Price adjustment: Azimut 60: $80.00");
    expect(migrated.email.html).not.toContain("before the rebuild");
  });

  it("an old card-fee label on a line is shown as the Service fee", () => {
    const old = VARIANTS.find((v) => v.label === "an old card fee label")!;
    const { text } = run(old).email;
    expect(text).toContain("Service fee: $80.00");
    expect(text).not.toMatch(/credit card/i);
  });

  it.each([
    ["Card processing fee", "Service fee"],
    ["Credit card fee", "Service fee"],
    ["credit-card processing fees", "Service fee"],
    ["Processing fee", "Service fee"],
    ["Convenience fee", "Service fee"],
    ["Fee", "Service fee"],
    ["Service fee", "Service fee"],
    ["Cleaning fee", "Cleaning fee"],
    ["Charter, 4 hours", "Charter, 4 hours"],
    ["Price adjustment (before the rebuild)", "Price adjustment"],
    ["Price adjustment (before the rebuild): Azimut 60", "Price adjustment: Azimut 60"],
  ])("lineLabel(%j) is %j", (label, shown) => {
    expect(lineLabel(label)).toBe(shown);
  });

  it("a party lists each boat, its time, place and guests", () => {
    const party = VARIANTS.find((v) => v.name === "guest.request_received")!;
    const { subject, text } = run(party).email;
    expect(subject).toBe("We received your request — Azimut 60 + 1 more");
    expect(text).toContain("Yacht 1: Azimut 60");
    expect(text).toContain("Yacht 2: Pershing 70");
    expect(text).toContain("Where: Bayside Marketplace, gate B");
    expect(text).toContain("Occasion: Birthday");
  });

  it("trip details say where, when, what to bring, and that gratuity isn't included (rules 14, 4.3)", () => {
    const { text, html } = renderEmail("guest.trip_details", SAMPLES["guest.trip_details"]);
    expect(text).toContain("When: Sat, Nov 7 · 10:00 AM – 2:00 PM EST");
    expect(text).toContain("Where: Miami Beach Marina, slip 12");
    expect(text).toContain("What to bring\n- A photo ID for the lead guest");
    expect(text).toContain(
      "Gratuity isn't included in your price\nIt's up to you, usually 10 to 20%"
    );
    expect(visibleText(html)).toContain("Gratuity isn't included in your price");
    expect(renderSms("guest.trip_details", SAMPLES["guest.trip_details"])).toBe(
      "KOS Yachts: your trip on Azimut 60, Sat, Nov 7, 10:00 AM - 2:00 PM EST. Meet at: Miami Beach Marina, slip 12. " +
        "Bring ID, sunscreen and a towel. Gratuity isn't included in your price."
    );
  });

  it("the quote also says gratuity isn't included", () => {
    expect(renderEmail("guest.trip_link", SAMPLES["guest.trip_link"]).text).toContain(
      "Gratuity for the crew isn't included in the price."
    );
  });

  it("trip details pick their boat by trip boat id, never by position", () => {
    const { subject, text } = renderEmail("guest.trip_details", {
      trip: PARTY_TRIP,
      tripBoatId: "tb-2",
    });
    expect(subject).toBe("Your trip details — Pershing 70");
    expect(text).toContain("Where: Bayside Marketplace, gate B");
    expect(text).not.toContain("Azimut 60");
  });

  it("trip details for a boat that isn't on the trip fail to render, never show another boat", () => {
    expect(() =>
      renderEmail("guest.trip_details", { trip: PARTY_TRIP, tripBoatId: "tb-removed" })
    ).toThrow(new RangeError("Trip boat tb-removed isn't on trip KOS-1042"));
    expect(() =>
      renderSms("guest.trip_details", { trip: PARTY_TRIP, tripBoatId: "tb-removed" })
    ).toThrow(RangeError);
  });

  it("trip details without a meeting point promise one", () => {
    const { text } = renderEmail("guest.trip_details", {
      trip: sampleTrip({ boats: [{ ...sampleTrip().boats[0]!, dockInfo: null }] }),
      tripBoatId: "tb-1",
    });
    expect(text).toContain("Where: We'll confirm the meeting point with you.");
  });

  it("the cancellation says why", () => {
    expect(renderEmail("guest.trip_cancelled", SAMPLES["guest.trip_cancelled"]).text).toContain(
      "is cancelled because of the weather."
    );
  });

  it("a price rise asks for the difference only when the trip was paid in full before it", () => {
    const depositOnly = renderEmail("guest.balance_changed", SAMPLES["guest.balance_changed"]);
    expect(depositOnly.text).toContain("Pay the balance: https://kos.test/profile/trips/trip-1");
    expect(depositOnly.text).not.toContain("Pay the difference");
    const paidUp = run(VARIANTS.find((v) => v.label === "paid in full before the change")!);
    expect(paidUp.email.text).toContain(
      "Pay the difference: https://kos.test/profile/trips/trip-1"
    );
  });

  it("the refund shows what was refunded and paid, not a total that doesn't add up", () => {
    const { text } = renderEmail("guest.refund_issued", SAMPLES["guest.refund_issued"]);
    expect(text).toContain(
      "Your refund\nRefunded today: $500.00\nPaid after refunds: $540.00\nLeft to pay: $1,540.00\nDue by: Friday, October 30"
    );
    expect(text).not.toContain("Total:");

    const cancelled = run(VARIANTS.find((v) => v.label === "a cancelled trip, a second refund")!);
    expect(cancelled.email.text).toContain(
      "Your refund\nRefunded today: $500.00\nRefunded in total: $750.00\nPaid after refunds: $290.00\n\n"
    );
    expect(cancelled.email.text).not.toMatch(/Left to pay|Due by|Total:/);

    // A pending bank refund isn't in the trip's money yet: no totals that leave it out.
    const pending = run(VARIANTS.find((v) => v.label === "a bank refund still pending")!);
    expect(pending.email.text).toContain(
      "Your refund\nRefunded today: $500.00\nLeft to pay: $1,040.00"
    );
    expect(pending.email.text).not.toMatch(/Refunded in total|Paid after refunds/);
  });

  it("the refund names no due date while a bank payment that covers the rest is clearing", () => {
    const sample = SAMPLES["guest.refund_issued"];
    const { text } = renderEmail("guest.refund_issued", {
      ...sample,
      trip: sampleTrip({ money: { ...sample.trip.money, clearingCents: 154_000, options: [] } }),
    });
    expect(text).toContain("Left to pay: $1,540.00\nBank payment clearing: $1,540.00");
    expect(text).not.toContain("Due by");
  });

  it("the refund says how it comes back, and when for a card", () => {
    expect(renderEmail("guest.refund_issued", SAMPLES["guest.refund_issued"]).text).toContain(
      "We've refunded $500.00 to your card for your trip KOS-1042.\n\nIt usually shows on your statement within 5 to 10 business days."
    );
    const zelle = run(VARIANTS.find((v) => v.label === "by Zelle")!);
    expect(zelle.email.text).toContain("We've refunded $250.00 by Zelle");
    expect(zelle.email.text).not.toContain("business days");
  });
});

describe("the account templates", () => {
  it("the code email shows the code large, in its own block", () => {
    const { subject, previewText, text, html } = renderEmail(
      "auth.sign_in_code",
      SAMPLES["auth.sign_in_code"]
    );
    expect(subject).toBe("Your KOS Yachts sign-in code");
    expect(previewText).toBe("482913 is your sign-in code. It works for 10 minutes.");
    expect(text).toContain("\n\n482913\n\n");
    expect(html).toMatch(/font-size:30px;[^>]*letter-spacing:0\.3em;[^>]*>482913<\/td>/);
    expect(text).toContain("Here's your code to sign in to KOS Yachts.");
    expect(text).not.toMatch(/confirm/i);
    expect(
      renderSms("auth.sign_in_code", { code: "000111", expiresInMinutes: 1, purpose: "sign-in" })
    ).toBe("000111 is your KOS Yachts sign-in code. It works for 1 minute.");
  });

  it("the code to confirm an email says so, and never mentions signing in", () => {
    const data = { code: "482913", expiresInMinutes: 10, purpose: "confirm-email" } as const;
    const { subject, previewText, text } = renderEmail("auth.sign_in_code", data);
    expect(subject).toBe("Your code to confirm your email — KOS Yachts");
    expect(previewText).toBe("482913 confirms your email. It works for 10 minutes.");
    expect(text).toContain("\n\n482913\n\n");
    expect(text).toContain("Here's your code to confirm the email on your KOS Yachts account.");
    expect(text).toContain("Don't share the code with anyone.");
    expect(text).not.toMatch(/sign in|sign-in/i);
    expect(renderSms("auth.sign_in_code", data)).toBe(
      "482913 is your KOS Yachts code to confirm your email. It works for 10 minutes."
    );
  });

  it("the email change's first code, to the current address, names the new one", () => {
    const data = {
      code: "482913",
      expiresInMinutes: 10,
      purpose: "approve-email-change",
      newEmail: "maria.new@example.com",
    } as const;
    const { subject, previewText, text } = renderEmail("auth.sign_in_code", data);
    expect(subject).toBe("Your code to change your email — KOS Yachts");
    expect(previewText).toBe(
      "482913 approves changing your email to maria.new@example.com. It works for 10 minutes."
    );
    expect(text).toContain("\n\n482913\n\n");
    expect(text).toContain(
      "Someone signed in to your KOS Yachts account asked to change its email to maria.new@example.com. If that was you, here's your code to approve it."
    );
    expect(text).toContain("Don't share the code with anyone, and change your password.");
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/sign in to|sign-in code/i);
    expect(renderSms("auth.sign_in_code", data)).toBe(
      "482913 is your KOS Yachts code to change your email to maria.new@example.com. It works for 10 minutes."
    );
  });

  it("the email change's code to the new address says what it does, with no link", () => {
    const data = { code: "482913", expiresInMinutes: 10, purpose: "change-email" } as const;
    const { subject, previewText, text } = renderEmail("auth.sign_in_code", data);
    expect(subject).toBe("Your code to change your KOS Yachts email to this address");
    expect(previewText).toBe(
      "482913 makes this the email on your KOS Yachts account. It works for 10 minutes."
    );
    expect(text).toContain("\n\n482913\n\n");
    expect(text).toContain("Here's your code to make this the email on your KOS Yachts account.");
    expect(text).toContain("You can ignore this email; nothing changes.");
    expect(text).toContain("Don't share the code with anyone.");
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/sign in|sign-in/i);
    expect(renderSms("auth.sign_in_code", data)).toBe(
      "482913 is your KOS Yachts code to change your email to this address. It works for 10 minutes."
    );
  });

  it("no account email carries a confirm link any more", () => {
    const names = Object.keys(SAMPLES).filter((name) => name.startsWith("auth."));
    expect(names.sort()).toEqual(["auth.reset_password", "auth.sign_in_code"]);
  });

  describe("the password email", () => {
    const url = "https://kos.test/api/auth/reset-password/tok?callbackURL=%2Freset-password";
    const setup = (roles: Role[]) =>
      renderEmail("auth.reset_password", {
        kind: "setup",
        name: "Dana",
        url,
        email: "dana@example.com",
        signInUrl: "https://kos.test/sign-in",
        roles,
      });

    it("sets up a new login: what they were added as, a code to sign in, a password optional", () => {
      const { subject, previewText, text, html } = setup(["admin"]);
      expect(subject).toBe("You've been added to KOS Yachts");
      expect(previewText).toBe(
        "You've been added to KOS Yachts as an admin. Sign in with a code we email you."
      );
      expect(text).toContain(
        "You've been added to KOS Yachts as an admin.\n\nTo sign in, enter dana@example.com on the sign-in page and we'll email you a code. You don't need a password."
      );
      // The main button signs in with a code, with nothing about them in the address.
      expect(text).toContain("Sign in with a code: https://kos.test/sign-in\n");
      // Choosing a password is the smaller link under it, and lasts an hour.
      expect(text).toContain(`Or choose a password: ${url}`);
      // A code is asked for any time (each lasts 10 minutes); the link lasts an hour.
      expect(text).toContain(
        "You can sign in with a code any time; the link to choose a password works for one hour. Not expecting this? You can ignore this email."
      );
      expect(html).toMatch(/text-decoration:underline;">Or choose a password<\/a>/);
      expect(html.match(/padding:16px 36px/g)).toHaveLength(1);
      expect(text).not.toMatch(/created for you|google|iphone|app store|added you/i);
    });

    it("names each role in words, and two together", () => {
      const as = (roles: Role[]) => setup(roles).text.split("\n")[2];
      expect(as(["admin", "superadmin"])).toBe("You've been added to KOS Yachts as an admin.");
      expect(as(["broker"])).toBe("You've been added to KOS Yachts as a broker.");
      expect(as(["captain"])).toBe("You've been added to KOS Yachts as a captain.");
      expect(as(["crew"])).toBe("You've been added to KOS Yachts as crew.");
      expect(as(["crew", "captain"])).toBe(
        "You've been added to KOS Yachts as a captain and crew."
      );
      expect(as(["broker", "admin"])).toBe(
        "You've been added to KOS Yachts as an admin and a broker."
      );
      expect(as(["admin", "broker", "crew"])).toBe(
        "You've been added to KOS Yachts as an admin, a broker and crew."
      );
      expect(as(["customer"])).toBe("You've been added to KOS Yachts.");
    });

    it("names the staff's department roles as the team they join", () => {
      const as = (roles: Role[]) => setup(roles).text.split("\n")[2];
      expect(as(["ops"])).toBe("You've been added to KOS Yachts as part of the operations team.");
      expect(as(["finance"])).toBe("You've been added to KOS Yachts as part of the finance team.");
      expect(as(["marketing"])).toBe(
        "You've been added to KOS Yachts as part of the marketing team."
      );
      // Operations make captains: the words join the same way.
      expect(as(["ops", "captain"])).toBe(
        "You've been added to KOS Yachts as part of the operations team and a captain."
      );
    });

    it("a first password for someone who signs in without one never says it was created for them", () => {
      const first = VARIANTS.find((v) => v.label.startsWith("a first password"))!;
      const { email, sms } = run(first);
      expect(email.subject).toBe("Choose a password for your KOS Yachts account");
      expect(email.text).toContain(
        "Here's your link to choose a password for your KOS Yachts account. It works for one hour. You can still sign in with a code by email too."
      );
      expect(email.text).toContain("Choose a password: https://kos.test/reset?token=abc");
      expect(sms).toBe("KOS Yachts: choose a password here: https://kos.test/reset?token=abc");
      expect(email.text.replace(/https?:\S+/g, "")).not.toMatch(/created|added|reset/i);
    });

    it("a reset is a reset", () => {
      const { subject, text } = renderEmail("auth.reset_password", SAMPLES["auth.reset_password"]);
      expect(subject).toBe("Reset your password — KOS Yachts");
      expect(text).toContain(
        "We received a request to reset the password on your KOS Yachts account. The link below works for one hour."
      );
      expect(text).toContain("Choose a new password: https://kos.test/reset?token=abc");
      expect(text).not.toMatch(/created|added/i);
    });
  });
});

describe("the owner templates", () => {
  it("owner.paid lists each charter and the total, and says how the money comes", () => {
    const { subject, text } = renderEmail("owner.paid", SAMPLES["owner.paid"]);
    expect(subject).toBe("KOS Yachts sent you $1,600.00");
    expect(text).toContain("Charters\nNov 7 · KOS-1042 · Azimut 60: $1,600.00\nTotal: $1,600.00");
    expect(text).toContain("Bank deposits usually land in 1 to 2 business days.");
    expect(text).toContain("See your earnings: https://kos.test/owner/earnings");
    const zelle = run(
      VARIANTS.find((v) => v.name === "owner.paid" && v.label.startsWith("by Zelle"))!
    );
    expect(zelle.email.text).toContain("by Zelle for 2 charters");
    expect(zelle.email.text).toContain("Zelle usually arrives within minutes.");
    expect(zelle.email.text).not.toContain("See your earnings");
  });

  it("a charter email names the guest with their email and phone and the trip price (A2); the text doesn't", () => {
    const owner = renderEmail("owner.confirm_request", SAMPLES["owner.confirm_request"]);
    expect(owner.text).toContain("Guest: Maria Lopez");
    expect(owner.text).toContain("Email: maria@example.com");
    expect(owner.text).toContain("Phone: +1 (305) 555-0142");
    expect(owner.text).toContain("Trip price: $3,100.00");
    expect(owner.text).toContain("You earn: $2,400.00");
    // A manager's copy: the guest and the price, no pay.
    const manager = renderEmail("owner.new_booking", {
      ...SAMPLES["owner.new_booking"],
      charter: sampleCharter({ payCents: null }),
    });
    expect(manager.text).toContain("Guest: Maria Lopez");
    expect(manager.text).toContain("Trip price: $3,100.00");
    expect(manager.text).not.toContain("You earn");
    // Not priced yet: no price row.
    expect(
      renderEmail("owner.confirm_request", {
        ...SAMPLES["owner.confirm_request"],
        charter: sampleCharter({ guestPriceCents: null }),
      }).text
    ).not.toContain("Trip price");
    const sms = renderSms("owner.confirm_request", SAMPLES["owner.confirm_request"]);
    expect(sms).not.toContain("Maria");
    expect(sms).not.toContain("maria@example.com");
  });

  it("an ask says whether the guest has paid, never that the guest pays after a yes (B36)", () => {
    const before = SAMPLES["owner.confirm_request"];
    const email = renderEmail("owner.confirm_request", before);
    expect(email.previewText).toBe(
      "Answer by Fri 2:15 PM EST. Not booked yet: the guest hasn't paid."
    );
    expect(email.text).toContain("Not booked yet: the guest hasn't paid.");
    expect(renderSms("owner.confirm_request", before)).toContain(
      "You'd earn $2,400.00. Not booked yet. Answer by"
    );
    const paid = { ...before, charter: sampleCharter({ booked: true }) };
    expect(renderEmail("owner.confirm_reminder", paid).text).toContain(
      "The guest has paid. KOS Yachts confirms the booking once you say yes."
    );
    expect(renderSms("owner.confirm_request", paid)).toContain("The guest has paid. Answer by");
    // Before their pay is set, the owner is still asked, with no "You'd earn" (B33).
    const noPay = { ...before, charter: sampleCharter({ payCents: null }) };
    expect(renderEmail("owner.confirm_request", noPay).text).not.toContain("You earn");
    expect(renderSms("owner.confirm_request", noPay)).not.toContain("earn");
    for (const s of ALL_SAMPLES.filter((x) => x.name.startsWith("owner."))) {
      const { email: e, sms } = run(s);
      expect(`${e.text} ${sms ?? ""}`, title(s)).not.toContain("after you say yes");
    }
    // Told it's booked: nothing to answer.
    const booked = renderEmail("owner.new_booking", SAMPLES["owner.new_booking"]);
    expect(booked.text).not.toContain("Can't do it");
    expect(booked.text).not.toContain("answer by");
    // Paid while their ask is running: told the guest paid, and still asked to answer.
    const waiting = VARIANTS.find(
      (v) => v.name === "owner.new_booking" && v.label.startsWith("paid while")
    )!;
    const paidAsk = run(waiting);
    expect(paidAsk.email.subject).toBe("The guest paid: can Kismet do Sat Nov 28, 11 AM-3 PM EST?");
    expect(paidAsk.email.text).toContain("KOS Yachts confirms the booking once you say yes.");
    expect(paidAsk.email.text).toContain("Please answer by Fri 2:15 PM EST.");
    expect(paidAsk.email.text).not.toContain("Not booked yet");
    expect(paidAsk.sms).toContain("the guest has paid for Kismet Sat Nov 28");
  });

  it("owner mail never repeats the phone number the footer already gives", () => {
    for (const s of ALL_SAMPLES.filter((x) => x.name.startsWith("owner.") && !isTeamMail(x))) {
      const { text } = run(s).email;
      expect(text.match(/\(305\) 521-8877/g), title(s)).toHaveLength(1);
    }
  });

  it("the invite names who sent it, or doesn't when KOS Yachts did", () => {
    expect(renderEmail("owner.invite", SAMPLES["owner.invite"]).text).toContain(
      "Sam Rivera added you as a manager of Rivera Yachts in the KOS Yachts owner portal. You'll see the boats, calendar and charters."
    );
    const house = run(VARIANTS.find((v) => v.name === "owner.invite")!);
    expect(house.email.text).toContain("You've been added as an owner of Rivera Yachts");
    expect(house.email.text).toContain("This link works until October 29 at 11:00 AM EDT,");
    // An invite made in the evening, Eastern time, expires that evening, not the next UTC day.
    expect(
      renderEmail("owner.invite", {
        ...SAMPLES["owner.invite"],
        expiresAt: "2026-10-29T01:30:00.000Z",
      }).text
    ).toContain("This link works until October 28 at 9:30 PM EDT,");
    expect(house.sms).toBe(
      "KOS Yachts: you're invited to Rivera Yachts. Accept: https://kos.test/owner-invite/tok"
    );
  });

  it("the monthly statement lists charters, the summary and payouts (rule 11.6)", () => {
    const { subject, text } = renderEmail(
      "owner.monthly_statement",
      SAMPLES["owner.monthly_statement"]
    );
    expect(subject).toBe("Your KOS Yachts statement for October 2026");
    expect(text).toContain("Charters\nOct 7 · KOS-1042 · Azimut 60: $1,600.00\nOct 18 · KOS-1051");
    expect(text).toContain(
      "Summary\nYour pay: $2,800.00\nPaid to you in October: $1,600.00\nStill owed: $1,200.00"
    );
    expect(text).toContain("Payouts\nOct 7 · KOS-1042 · Azimut 60: $1,600.00");
  });

  it("a month with no charters says so, and a voided payout shows negative", () => {
    const empty = run(VARIANTS.find((v) => v.name === "owner.monthly_statement")!);
    expect(empty.email.text).toContain(
      "Here's your statement for September 2026. There were no charters on your boats in September."
    );
    expect(empty.email.text).toContain("Paid to you in September: -$500.00");
    expect(empty.email.text).not.toContain("Charters\n");
    expect(empty.email.text).toContain("Aug 30 · KOS-1001 · Azimut 60: -$500.00");
  });

  it("the insurance reminder goes to the owner in brand mail, to the team in team mail (rule 3.7)", () => {
    const owner = renderEmail("owner.insurance_expiring", SAMPLES["owner.insurance_expiring"]);
    expect(owner.subject).toBe("Azimut 60's insurance expires Nov 15");
    expect(owner.text).toContain("expires on Sunday, November 15");
    expect(owner.text).toContain("Open your boat: https://kos.test/owner/boats/boat-1");
    const team = renderEmail("owner.insurance_expiring", {
      ...SAMPLES["owner.insurance_expiring"],
      audience: "team",
      boatUrl: "https://kos.test/admin/boats/boat-1",
    });
    expect(team.subject).toBe("Insurance expiring: Azimut 60");
    expect(team.text).not.toContain("Hi ");
    expect(team.text).toContain("Open in admin: https://kos.test/admin/boats/boat-1");
  });
});

describe("team mail", () => {
  it("a team alert skips empty lines, says where the figures are, and links to admin", () => {
    const { text, html } = renderEmail("team.alert", SAMPLES["team.alert"]);
    expect(text).toBe(
      "Maria paid her deposit\n\nTrip: KOS-1042\nGuest: Maria Lopez\n\n" +
        "Confirm the boat with the owner. Open the trip to see the figures.\n\n" +
        "Open in admin: https://kos.test/admin/trips/trip-1\n"
    );
    expect(html).toContain('href="https://kos.test/admin/trips/trip-1"');
    expect(html).toContain(">Maria paid her deposit</h1>");
  });

  it("no team mail carries an amount (Luke's rule), in any sample", () => {
    for (const s of ALL_SAMPLES.filter(isTeamMail)) {
      const { email, sms } = run(s);
      for (const out of [email.subject, email.previewText, email.text, sms]) {
        expect(out, title(s)).not.toMatch(/\$\s?\d/);
      }
    }
  });

  it("an older stored alert with amounts renders without them", () => {
    const stored: TemplateData["team.alert"] = {
      kind: "payout_overpaid",
      subject: "Owner overpaid: $250.00 · KOS-1042",
      heading: "Maria paid $1,040.00",
      lines: [
        { label: "Trip", value: "KOS-1042 · Azimut 60, Sat, Nov 7" },
        { label: "Paid above the new pay", value: "$250.00" },
        { label: "Message", value: "Our budget is about $3,000 for six" },
      ],
      note: "Their pay went down to $1,200.00: settle the $250.00 with the owner by hand.",
      link: "https://kos.test/admin/trips/trip-1",
      tripId: "trip-1",
    };
    const { subject, text } = renderEmail("team.alert", stored);
    const sms = renderSms("team.alert", stored);
    for (const out of [subject, text, sms]) expect(out).not.toMatch(/\$\s?\d/);
    expect(subject).toBe("Owner overpaid: an amount · KOS-1042");
    expect(text).toContain("Trip: KOS-1042 · Azimut 60, Sat, Nov 7");
    // A line that's only a figure goes; a sentence keeps its words.
    expect(text).not.toContain("Paid above the new pay");
    expect(text).toContain("Message: Our budget is about an amount for six");
    expect(text).toContain("Open the trip to see the figures.");
  });

  it("the jobs' alerts render with every line they pass", () => {
    const notConfirmed = run(VARIANTS.find((v) => v.label === "the not-confirmed job")!);
    expect(notConfirmed.email.text).toContain(
      "Azimut 60: Sat, Nov 7 · 10:00 AM – 2:00 PM EST\nAzimut 60: Needs the owner's OK and a captain"
    );
    const replyDue = run(VARIANTS.find((v) => v.label === "the reply-due job, no note")!);
    expect(replyDue.email.text).toContain("Came in: 21 hours ago");
    expect(replyDue.email.html).not.toContain("border-left:3px solid");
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
    const team = draftToHtml(draft({ layout: "team", heading: "<script>", greeting: null }));
    expect(team).toContain("&lt;script&gt;");
    expect(team).not.toContain("<script>");
  });

  it("only links http, https and mailto", () => {
    for (const layout of ["brand", "team"] as const) {
      const bad = draftToHtml(
        draft({ layout, blocks: [{ kind: "action", label: "Go", url: "javascript:alert(1)" }] })
      );
      expect(bad).not.toContain("href=");
      const good = draftToHtml(
        draft({ layout, blocks: [{ kind: "action", label: "Go", url: "https://kos.test" }] })
      );
      expect(good).toContain('href="https://kos.test"');
    }
  });

  it("links KOS Yachts' own inbox and phone number", () => {
    const html = draftToHtml(draft({ footer: "contact" }));
    expect(html).toContain('href="mailto:contact@kosyachts.com"');
    expect(html).toContain('href="tel:+13055218877"');
  });

  it("keeps an amount on one line and gives its label the rest of the row", () => {
    const rows = [{ label: "Charter, 4 hours", value: "$2,000.00" }];
    const amounts = draftToHtml(
      draft({ blocks: [{ kind: "rows", title: null, rows, amounts: true }] })
    );
    expect(amounts).toContain('<td width="100%"');
    expect(amounts).toContain("white-space:nowrap;");
    const plain = draftToHtml(draft({ blocks: [{ kind: "rows", title: null, rows }] }));
    expect(plain).toContain('<td width="40%"');
    expect(plain).not.toContain("white-space:nowrap;");
  });

  it("the text body lists rows, lists, the code and the button link", () => {
    const text = draftToText(
      draft({
        greeting: "Hi Maria,",
        blocks: [
          { kind: "paragraph", text: ["Hello ", { strong: "there" }, "."] },
          { kind: "code", code: "123456" },
          { kind: "list", title: "Next", items: ["One", "Two"] },
          { kind: "action", label: "Open", url: "https://kos.test" },
        ],
        signOff: "Warm regards,",
        footer: "contact",
      })
    );
    expect(text).toBe(
      "Hi Maria,\n\nHello there.\n\n123456\n\nNext\n- One\n- Two\n\nOpen: https://kos.test\n\nWarm regards,\nKOS Yachts\n\n" +
        "Questions? Reply to this email, write to contact@kosyachts.com, or call or text (305) 521-8877.\n"
    );
  });
});

describe("gsmSafe", () => {
  it("turns dots, dashes, curly quotes and narrow spaces into the GSM alphabet", () => {
    expect(gsmSafe("Sat, Nov 7 · 10:00 AM – 2:00 PM")).toBe("Sat, Nov 7, 10:00 AM - 2:00 PM");
    expect(gsmSafe("Maria’s “trip”…")).toBe('Maria\'s "trip"...');
    expect(gsmSafe("Plain text $5 & 10%")).toBe("Plain text $5 & 10%");
  });
});

describe("the captain's messages (PORTALS 10.1 row 25)", () => {
  it("the trip sheet has the boat, time, dock, pickup, guests and the guest's notes, and the invite", () => {
    const email = renderEmail("captain.trip_assigned", SAMPLES["captain.trip_assigned"]);
    expect(email.subject).toBe("Trip sheet — KOS-1047, Wavelength");
    expect(email.text).toContain("Hi Dan,");
    expect(email.text).toContain(
      "Trip sheet\nTrip: KOS-1047\nYacht: Wavelength\nWhen: Sun, Nov 8 · 1:00 PM – 7:00 PM EST\n" +
        "Dock: Miami Beach Marina, slip 12\nPickup: Bayside Marketplace, gate B\nGuests: 14\n" +
        "Lead guest: Maria Alvarez\nOccasion: Birthday"
    );
    expect(email.text).toContain("Notes from the guest\n- Two guests don't swim");
    expect(email.text).toContain("The calendar invite is attached.");
    expect(email.text).not.toContain("Not booked yet");
    expect(email.attachments).toHaveLength(1);
    const [ics] = email.attachments!;
    expect(ics).toMatchObject({
      filename: "KOS-1047.ics",
      contentType: "text/calendar; charset=utf-8; method=PUBLISH",
    });
    expect(ics!.content).toContain("UID:tb-1@kosyachts.com");
    expect(ics!.content).toContain("DTSTART:20261108T180000Z");
    expect(ics!.content).toContain("STATUS:CONFIRMED");
    expect(ics!.content).toContain("LOCATION:Bayside Marketplace\\, gate B");
  });

  it("a trip that isn't booked says so, in the email, the text and the invite", () => {
    const data = VARIANTS.find((v) => v.name === "captain.trip_assigned")!
      .data as TemplateData["captain.trip_assigned"];
    const email = renderEmail("captain.trip_assigned", data);
    expect(email.text).toContain("Not booked yet\nThe guest hasn't booked yet.");
    expect(email.text).toContain("Where: We'll confirm it with you");
    expect(email.attachments![0]!.content).toContain("STATUS:TENTATIVE");
    expect(email.attachments![0]!.content).not.toContain("LOCATION:");
    expect(renderSms("captain.trip_assigned", data)).toBe(
      "KOS Yachts: you're the captain for KOS-1047 on Wavelength, Sun, Nov 8, 1:00 PM - 7:00 PM EST. " +
        "Meet at: we'll confirm it. 14 guests. Not booked yet. The trip sheet is in your email."
    );
  });

  it("the text says where to meet: the pickup, else the dock", () => {
    expect(renderSms("captain.trip_assigned", SAMPLES["captain.trip_assigned"])).toContain(
      "Meet at: Bayside Marketplace, gate B. 14 guests. The trip sheet"
    );
    const dockOnly = VARIANTS.find((v) => v.name === "captain.trip_tomorrow")!
      .data as TemplateData["captain.trip_tomorrow"];
    expect(renderSms("captain.trip_tomorrow", dockOnly)).toBe(
      "KOS Yachts: tomorrow you're the captain for KOS-1047 on Wavelength, Sun, Nov 8, " +
        "1:00 PM - 7:00 PM EST. Meet at: Miami Beach Marina, slip 12. 14 guests."
    );
  });

  it("the reminder the day before has the sheet and no invite", () => {
    const email = renderEmail("captain.trip_tomorrow", SAMPLES["captain.trip_tomorrow"]);
    expect(email.subject).toBe("Tomorrow — KOS-1047, Wavelength");
    expect(email.text).toContain("you're the captain for KOS-1047 on Wavelength tomorrow.");
    expect(email.text).toContain("Trip sheet\nTrip: KOS-1047");
    expect(email.attachments).toBeUndefined();
  });

  it("no other template sends a file", () => {
    for (const s of ALL_SAMPLES.filter((x) => x.name !== "captain.trip_assigned")) {
      expect(run(s).email.attachments, title(s)).toBeUndefined();
    }
  });
});
