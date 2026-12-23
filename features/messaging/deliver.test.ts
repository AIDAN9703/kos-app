import { describe, expect, it } from "vitest";
import {
  alertAddresses,
  consentSkipReason,
  requiredConsent,
  resolveDelivery,
  TEST_INBOX,
  type ConsentFacts,
} from "./deliver";

const env = (over: Partial<Parameters<typeof resolveDelivery>[3]> = {}) => ({
  production: false,
  allowRealEmail: false,
  allowRealSms: false,
  adminAlertEmail: null,
  ...over,
});

describe("resolveDelivery", () => {
  it("sends everything as is in production", () => {
    for (const audience of ["guest", "owner", "team", "auth"] as const) {
      expect(resolveDelivery("a@x.com", "EMAIL", audience, env({ production: true }))).toEqual({
        deliverTo: "a@x.com",
        redirected: false,
        skippedReason: null,
      });
    }
    expect(
      resolveDelivery("+13055550100", "SMS", "guest", env({ production: true })).deliverTo
    ).toBe("+13055550100");
  });

  it("skips a message with no address", () => {
    expect(resolveDelivery("  ", "EMAIL", "guest", env({ production: true }))).toEqual({
      deliverTo: null,
      redirected: false,
      skippedReason: "no_recipient",
    });
  });

  it("sends guest, owner, crew and account email to the test inbox off production", () => {
    for (const audience of ["guest", "owner", "crew", "auth"] as const) {
      expect(resolveDelivery("Guest@X.com", "EMAIL", audience, env())).toEqual({
        deliverTo: TEST_INBOX,
        redirected: true,
        skippedReason: null,
      });
    }
  });

  it("sends real guest email off production with ALLOW_REAL_EMAIL=1", () => {
    expect(resolveDelivery("guest@x.com", "EMAIL", "guest", env({ allowRealEmail: true }))).toEqual(
      {
        deliverTo: "guest@x.com",
        redirected: false,
        skippedReason: null,
      }
    );
  });

  it("always lets a Resend test address through", () => {
    expect(resolveDelivery("bounced@resend.dev", "EMAIL", "guest", env()).deliverTo).toBe(
      "bounced@resend.dev"
    );
  });

  it("sends team email off production only to ADMIN_ALERT_EMAIL, never to a staff inbox", () => {
    const e = env({ adminAlertEmail: " Ops@kos.test , aidan@kos.test", allowRealEmail: true });
    expect(resolveDelivery("ops@kos.test", "EMAIL", "team", e)).toEqual({
      deliverTo: "ops@kos.test",
      redirected: false,
      skippedReason: null,
    });
    // ALLOW_REAL_EMAIL is about guests; a staff owner's inbox still isn't mailed.
    expect(resolveDelivery("broker@kos.test", "EMAIL", "team", e)).toEqual({
      deliverTo: TEST_INBOX,
      redirected: true,
      skippedReason: null,
    });
    expect(resolveDelivery("broker@kos.test", "EMAIL", "team", env()).deliverTo).toBe(TEST_INBOX);
  });

  it("sends texts off production only with ALLOW_REAL_SMS=1", () => {
    expect(resolveDelivery("+13055550100", "SMS", "guest", env())).toEqual({
      deliverTo: null,
      redirected: false,
      skippedReason: "not_production",
    });
    expect(
      resolveDelivery(
        "+13055550100",
        "SMS",
        "guest",
        env({ allowRealSms: true, allowRealEmail: false })
      ).deliverTo
    ).toBe("+13055550100");
    expect(
      resolveDelivery("+13055550100", "SMS", "guest", env({ allowRealEmail: true })).deliverTo
    ).toBe(null);
  });
});

describe("alertAddresses", () => {
  it("splits, trims and lowercases the list", () => {
    expect(alertAddresses(" A@x.com, ,b@Y.com ")).toEqual(["a@x.com", "b@y.com"]);
    expect(alertAddresses(null)).toEqual([]);
    expect(alertAddresses(undefined)).toEqual([]);
  });
});

describe("consent", () => {
  const at = new Date("2026-10-01T00:00:00Z");
  const later = new Date("2026-10-05T00:00:00Z");
  const facts = (over: Partial<ConsentFacts> = {}): ConsentFacts => ({
    smsConsentAt: null,
    smsOptedOutAt: null,
    marketingConsentAt: null,
    marketingUnsubscribedAt: null,
    ...over,
  });

  it("asks for SMS consent on every text to a guest", () => {
    expect(requiredConsent({ channel: "SMS", audience: "guest" })).toBe("sms");
    expect(requiredConsent({ channel: "EMAIL", audience: "guest" })).toBe(null);
    expect(requiredConsent({ channel: "SMS", audience: "team" })).toBe(null);
    // Owners agree to texts on their owner account (PORTALS 7.3).
    expect(requiredConsent({ channel: "SMS", audience: "owner" })).toBe("sms");
    expect(requiredConsent({ channel: "EMAIL", audience: "owner" })).toBe(null);
    // A captain's work texts need no guest consent; their own setting is checked before sending.
    expect(requiredConsent({ channel: "SMS", audience: "crew" })).toBe(null);
    expect(
      requiredConsent({ channel: "EMAIL", audience: "guest", requireConsent: "marketing" })
    ).toBe("marketing");
  });

  it("keeps the text agreement on every text to a guest or owner, whatever the caller asks", () => {
    // A marketing text needs marketing consent on top of the text agreement, never instead.
    expect(
      requiredConsent({ channel: "SMS", audience: "guest", requireConsent: "marketing" })
    ).toBe("sms_and_marketing");
    expect(
      requiredConsent({ channel: "SMS", audience: "owner", requireConsent: "marketing" })
    ).toBe("sms_and_marketing");
    expect(requiredConsent({ channel: "SMS", audience: "guest", requireConsent: "sms" })).toBe(
      "sms"
    );
    // Not a text to a guest or owner: what was asked.
    expect(requiredConsent({ channel: "SMS", audience: "crew", requireConsent: "marketing" })).toBe(
      "marketing"
    );
  });

  it("never texts marketing to someone who only agreed to marketing email", () => {
    const required = requiredConsent({
      channel: "SMS",
      audience: "guest",
      requireConsent: "marketing",
    });
    // Marketing email yes, no text agreement: skipped.
    expect(consentSkipReason(required, facts({ marketingConsentAt: at }))).toBe("no_sms_consent");
    // A STOP wins over both.
    expect(
      consentSkipReason(
        required,
        facts({ marketingConsentAt: at, smsConsentAt: at, smsOptedOutAt: later })
      )
    ).toBe("sms_opted_out");
    // The text agreement without marketing consent: skipped too.
    expect(consentSkipReason(required, facts({ smsConsentAt: at }))).toBe("no_marketing_consent");
    expect(
      consentSkipReason(
        required,
        facts({ smsConsentAt: at, marketingConsentAt: at, marketingUnsubscribedAt: later })
      )
    ).toBe("marketing_unsubscribed");
    // Both: it goes.
    expect(consentSkipReason(required, facts({ smsConsentAt: at, marketingConsentAt: at }))).toBe(
      null
    );
    expect(consentSkipReason(required, null)).toBe("no_customer");
  });

  it("needs SMS consent and no STOP (rule 14.1)", () => {
    expect(consentSkipReason(null, null)).toBe(null);
    expect(consentSkipReason("sms", null)).toBe("no_customer");
    expect(consentSkipReason("sms", facts())).toBe("no_sms_consent");
    expect(consentSkipReason("sms", facts({ smsConsentAt: at }))).toBe(null);
    expect(consentSkipReason("sms", facts({ smsConsentAt: later, smsOptedOutAt: at }))).toBe(
      "sms_opted_out"
    );
  });

  it("sends marketing email to everyone who hasn't unsubscribed (rule 14.2)", () => {
    expect(consentSkipReason("marketing", null)).toBe("no_customer");
    // Nobody needs a yes on record.
    expect(consentSkipReason("marketing", facts())).toBe(null);
    expect(consentSkipReason("marketing", facts({ marketingConsentAt: at }))).toBe(null);
    expect(consentSkipReason("marketing", facts({ marketingUnsubscribedAt: later }))).toBe(
      "marketing_unsubscribed"
    );
    expect(
      consentSkipReason(
        "marketing",
        facts({ marketingConsentAt: at, marketingUnsubscribedAt: later })
      )
    ).toBe("marketing_unsubscribed");
    // A yes of their own since then counts.
    expect(
      consentSkipReason(
        "marketing",
        facts({ marketingConsentAt: later, marketingUnsubscribedAt: at })
      )
    ).toBe(null);
  });
});
