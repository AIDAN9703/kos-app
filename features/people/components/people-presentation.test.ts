import { describe, expect, it } from "vitest";
import { WHY_NOT_MAILED } from "@/features/marketing/domain/mailable";
import {
  consentPlace,
  marketingEmailWords,
  marketingSmsWords,
  samePersonWords,
  tripSmsWords,
} from "./people-presentation";

/** The Marketing email row's words on a person's page. */
const NOW = new Date("2026-12-23T17:00:00.000Z");
const JUNE = new Date("2026-06-15T17:00:00.000Z");

type Row = Parameters<typeof marketingEmailWords>[0];
const row = (over: Partial<Row> = {}): Row => ({
  marketingWhyNot: null,
  marketingConsentAt: null,
  marketingConsentSource: null,
  marketingUnsubscribedAt: null,
  broker: null,
  ...over,
});
const words = (over?: Partial<Row>) => marketingEmailWords(row(over), NOW);

describe("marketingEmailWords", () => {
  it("says when and where they agreed only when they did", () => {
    expect(words()).toBe("Subscribed");
    expect(words({ marketingConsentAt: JUNE, marketingConsentSource: "news form" })).toMatch(
      /^Subscribed since .*Jun.*, with the news page's form$/
    );
    expect(words({ marketingConsentAt: JUNE, marketingConsentSource: "profile settings" })).toMatch(
      /, in their profile$/
    );
  });

  it("says when they unsubscribed, whatever they said before", () => {
    expect(
      words({
        marketingWhyNot: "UNSUBSCRIBED",
        marketingConsentAt: JUNE,
        marketingUnsubscribedAt: JUNE,
      })
    ).toMatch(/^Unsubscribed .*Jun/);
  });

  it("gives everyone else the reason none goes to them", () => {
    expect(words({ marketingWhyNot: "WORKS_WITH_KOS" })).toBe(
      "Not sent: they work with KOS. They can switch it on in their profile."
    );
    expect(words({ marketingWhyNot: "BROKERS_CLIENT" })).toBe(
      "Not sent: they're a broker's client"
    );
    for (const why of WHY_NOT_MAILED.filter((w) => w !== "UNSUBSCRIBED")) {
      expect(words({ marketingWhyNot: why }), why).toMatch(/^Not sent: /);
    }
  });
});

describe("the SMS rows", () => {
  type Sms = Parameters<typeof marketingSmsWords>[0];
  const sms = (over: Partial<Sms> = {}) =>
    marketingSmsWords(
      {
        marketingSmsWhyNot: null,
        marketingSmsConsentAt: JUNE,
        marketingSmsConsentSource: "website:home",
        smsOptedOutAt: null,
        broker: null,
        ...over,
      },
      NOW
    );
  const trips = (over: Partial<Parameters<typeof tripSmsWords>[0]> = {}) =>
    tripSmsWords({ smsConsentAt: null, smsConsentSource: null, smsOptedOutAt: null, ...over }, NOW);

  it("say when and where each yes came from, and nothing is on without one", () => {
    expect(sms()).toMatch(/^Subscribed since .*Jun.*, on the home page's form$/);
    expect(sms({ marketingSmsWhyNot: "NO_CONSENT", marketingSmsConsentAt: null })).toBe(
      "Not subscribed"
    );
    expect(trips()).toBe("Not agreed");
    expect(trips({ smsConsentAt: JUNE, smsConsentSource: "profile settings" })).toMatch(
      /^Agreed .*Jun.*, in their profile$/
    );
  });

  it("say when a STOP reply ended both, whatever they agreed to before", () => {
    const stopped = { smsOptedOutAt: JUNE };
    expect(sms({ ...stopped, marketingSmsWhyNot: "OPTED_OUT" })).toMatch(/^Replied STOP on .*Jun/);
    expect(
      sms({ ...stopped, marketingSmsWhyNot: "NO_CONSENT", marketingSmsConsentAt: null })
    ).toMatch(/^Replied STOP on /);
    expect(trips({ ...stopped, smsConsentAt: JUNE })).toMatch(/^Replied STOP on /);
  });

  it("say why someone who said yes still gets none", () => {
    for (const why of [
      "NUMBER_CHANGED",
      "NOT_A_US_NUMBER",
      "OPTED_OUT",
      "BROKERS_CLIENT",
      "DEACTIVATED",
    ] as const) {
      expect(sms({ marketingSmsWhyNot: why }), why).toMatch(/^Not sent: /);
    }
  });
});

describe("samePersonWords", () => {
  const listed = { id: "c-sam", name: "Sam", email: "sam@example.com", unsubscribed: false };

  it("names who has the address, and says when they unsubscribed", () => {
    expect(samePersonWords("Dana Diaz", listed)).toBe(
      "Sam is on the mailing list with sam@example.com. If that's Dana Diaz, KOS keeps one record of them. You can't undo this."
    );
    expect(samePersonWords("Dana Diaz", { ...listed, unsubscribed: true })).toBe(
      "Sam (unsubscribed) is on the mailing list with sam@example.com. If that's Dana Diaz, KOS keeps one record of them, still unsubscribed. You can't undo this."
    );
  });
});

describe("consentPlace", () => {
  it("has words for every way onto the list", () => {
    for (const source of ["news", "added", "news form", "profile settings"]) {
      expect(consentPlace(source), source).toBeTruthy();
    }
  });
});
