import { describe, expect, it } from "vitest";
import { isPlaceholderEmail } from "@/shared/lib/utils/people-display";
import { factsOf, RULE_CASES } from "@/test/marketing-rule.cases";
import {
  hasUnsubscribed,
  isBookingSiteAddress,
  isMailable,
  isOwnYes,
  isRealEmail,
  NEWS_FORM_CONSENT_SOURCE,
  newsSwitchIsOn,
  PROFILE_CONSENT_SOURCE,
  STAND_IN_ADDRESS_DOMAIN,
  WHY_NOT_MAILED,
  whyNotMailed,
  worksWithKos,
} from "./mailable";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("whyNotMailed", () => {
  it.each(RULE_CASES)("$name: $whyNot", (c) => {
    expect(whyNotMailed(factsOf(c))).toBe(c.whyNot);
    expect(isMailable(factsOf(c))).toBe(c.whyNot === null);
  });

  it("off the live site lets through only test addresses", () => {
    for (const c of RULE_CASES) {
      const facts = factsOf(c);
      const expected =
        c.whyNot === "NO_EMAIL" || facts.email?.endsWith("@resend.dev")
          ? c.whyNot
          : "NOT_A_TEST_ADDRESS";
      expect(whyNotMailed(facts, { testAddressesOnly: true }), c.name).toBe(expected);
    }
  });

  it("has a case for every reason", () => {
    const seen = new Set(RULE_CASES.map((c) => c.whyNot));
    for (const reason of WHY_NOT_MAILED) {
      if (reason !== "NOT_A_TEST_ADDRESS") expect(seen.has(reason), reason).toBe(true);
    }
  });
});

describe("the address", () => {
  it("knows a person's own address, however it was typed", () => {
    expect(isRealEmail("  Robin@Example.com ")).toBe(true);
    for (const none of [null, undefined, "", "robin", "Robin@Guest.Airbnb.com"]) {
      expect(isRealEmail(none), String(none)).toBe(false);
    }
  });

  it("knows a booking site's address from the site's own staff", () => {
    expect(isBookingSiteAddress("x@user.airbnb.com")).toBe(true);
    expect(isBookingSiteAddress("x@guest.airbnb.co.uk")).toBe(true);
    expect(isBookingSiteAddress("x@reply.boatsetter.com")).toBe(true);
    expect(isBookingSiteAddress("robin@airbnb.com")).toBe(false);
    expect(isBookingSiteAddress("robin@example.com")).toBe(false);
  });

  it("calls the same address a stand-in as the rest of the app", () => {
    expect(isPlaceholderEmail(`sam${STAND_IN_ADDRESS_DOMAIN}`)).toBe(true);
  });
});

describe("what they said", () => {
  it("an unsubscribe holds until a newer yes", () => {
    const said = (yes: string | null, no: string | null) => ({
      marketingConsentAt: yes ? day(yes) : null,
      marketingUnsubscribedAt: no ? day(no) : null,
    });
    expect(hasUnsubscribed(said(null, null))).toBe(false);
    expect(hasUnsubscribed(said("2026-01-01", null))).toBe(false);
    expect(hasUnsubscribed(said(null, "2026-01-01"))).toBe(true);
    expect(hasUnsubscribed(said("2026-01-01", "2026-02-01"))).toBe(true);
    expect(hasUnsubscribed(said("2026-02-01", "2026-02-01"))).toBe(true);
    expect(hasUnsubscribed(said("2026-03-01", "2026-02-01"))).toBe(false);
  });

  it("only the News switch and the news form are the person's own yes", () => {
    expect(isOwnYes(PROFILE_CONSENT_SOURCE)).toBe(true);
    expect(isOwnYes(NEWS_FORM_CONSENT_SOURCE)).toBe(true);
    for (const source of [
      null,
      "booking_form",
      "contact_form",
      "staff:admin-1",
      "import:Boat show",
      `legacy:${PROFILE_CONSENT_SOURCE}`,
    ]) {
      expect(isOwnYes(source), String(source)).toBe(false);
    }
  });
});

describe("worksWithKos", () => {
  it("is staff, a broker, a captain, crew or an owner; not a guest", () => {
    for (const role of [
      "admin",
      "superadmin",
      "ops",
      "finance",
      "marketing",
      "broker",
      "captain",
      "crew",
    ] as const) {
      expect(worksWithKos({ roles: [role], isOwner: false }), role).toBe(true);
    }
    expect(worksWithKos({ roles: [], isOwner: true })).toBe(true);
    expect(worksWithKos({ roles: ["customer"], isOwner: false })).toBe(false);
    expect(worksWithKos({ roles: [], isOwner: false })).toBe(false);
  });
});

describe("newsSwitchIsOn", () => {
  const guest = {
    marketingConsentAt: null,
    marketingConsentSource: null,
    marketingUnsubscribedAt: null,
    worksWithKos: false,
  };
  const switchedOn = {
    marketingConsentAt: day("2026-03-01"),
    marketingConsentSource: PROFILE_CONSENT_SOURCE,
  };

  it("is on for a guest until they turn it off", () => {
    expect(newsSwitchIsOn(guest)).toBe(true);
    expect(newsSwitchIsOn({ ...guest, marketingUnsubscribedAt: day("2026-02-01") })).toBe(false);
    expect(
      newsSwitchIsOn({ ...guest, ...switchedOn, marketingUnsubscribedAt: day("2026-02-01") })
    ).toBe(true);
  });

  it("is off for someone who works with KOS until they turn it on", () => {
    const them = { ...guest, worksWithKos: true };
    expect(newsSwitchIsOn(them)).toBe(false);
    expect(
      newsSwitchIsOn({
        ...them,
        marketingConsentAt: day("2026-01-01"),
        marketingConsentSource: "legacy:Crew",
      })
    ).toBe(false);
    expect(newsSwitchIsOn({ ...them, ...switchedOn })).toBe(true);
    expect(
      newsSwitchIsOn({ ...them, ...switchedOn, marketingUnsubscribedAt: day("2026-04-01") })
    ).toBe(false);
  });

  it("agrees with the rule for everyone who has an address and isn't a broker's client", () => {
    for (const c of RULE_CASES) {
      const facts = factsOf(c);
      const why = whyNotMailed(facts);
      if (why === null || why === "UNSUBSCRIBED" || why === "WORKS_WITH_KOS") {
        expect(newsSwitchIsOn(facts), c.name).toBe(why === null);
      }
    }
  });
});
