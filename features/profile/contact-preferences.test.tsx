import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { offerTextsSwitchAgreement, textTerms } from "@/features/marketing/domain/text-words";
import type { ContactPreferences } from "./profile.types";

/** Account settings' News and offers-by-text rows: whose switch it is, and when there is none to press. */
const m = vi.hoisted(() => ({
  me: {} as Record<string, unknown>,
  customer: null as Record<string, unknown> | null,
  worksWithKos: false,
  runUseCase: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/auth/auth", () => ({ auth: {} }));
vi.mock("@/shared/lib/utils/auth-utils", () => ({
  assertSignedIn: async () => m.me,
  authRequestHeaders: async () => new Headers(),
  hasRole: () => false,
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  findCustomerByUser: async () => m.customer,
  getCustomer: async () => m.customer,
}));
vi.mock("@/features/customers/use-cases", () => ({
  findOrCreateCustomer: "findOrCreateCustomer",
  recordConsent: "recordConsent",
}));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/marketing/queries/contacts.reads", () => ({
  marketingStanding: async () => ({ whyNot: null, worksWithKos: m.worksWithKos }),
}));
vi.mock("@/features/profile/profile.service", () => ({}));
vi.mock("@/features/profile/use-cases", () => ({}));
vi.mock("@/features/profile/account.actions", () => ({ updateContactPreferences: vi.fn() }));

const { getMyContactPreferences, updateMyContactPreferences } = await import("./profile.data");
const { NotificationPreferencesForm } = await import(
  "./components/settings/NotificationPreferencesForm"
);

const robin = {
  id: "c-robin",
  phone: null,
  brokerId: null,
  marketingSmsConsentAt: null,
  marketingSmsConsentSource: null,
  marketingSmsConsentPhone: null,
  smsConsentAt: null,
  smsOptedOutAt: null,
  marketingConsentAt: null,
  marketingConsentSource: null,
  marketingUnsubscribedAt: null,
};

beforeEach(() => {
  m.runUseCase.mockClear();
  m.me = {
    id: "u-robin",
    name: "Robin",
    phoneNumber: null,
    roles: ["customer"],
    isOwner: false,
    emailVerified: true,
  };
  m.customer = robin;
  m.worksWithKos = false;
});

describe("getMyContactPreferences, News and offers", () => {
  it("is on for a guest, and off for someone who works with KOS, until they change it", async () => {
    expect(await getMyContactPreferences()).toMatchObject({ marketing: true, newsRow: "SWITCH" });
    m.customer = null;
    expect(await getMyContactPreferences()).toMatchObject({ marketing: true, newsRow: "SWITCH" });
    m.customer = robin;
    m.worksWithKos = true;
    expect(await getMyContactPreferences()).toMatchObject({ marketing: false, newsRow: "SWITCH" });
  });

  it("waits for a confirmed email: before that nothing could be saved", async () => {
    m.customer = null;
    m.me = { ...m.me, emailVerified: false };
    expect(await getMyContactPreferences()).toMatchObject({
      marketing: false,
      newsRow: "CONFIRM_EMAIL",
    });
  });

  it("isn't there for a broker's own client, whom KOS sends no offers", async () => {
    m.customer = { ...robin, brokerId: "brk-1" };
    expect(await getMyContactPreferences()).toMatchObject({ newsRow: "NONE" });
  });
});

describe("offers and news by text", () => {
  const yes = {
    ...robin,
    phone: "+13055550123",
    marketingSmsConsentAt: new Date("2026-12-01T15:00:00Z"),
    marketingSmsConsentPhone: "+13055550123",
  };

  it("is off until they say yes, and only on for the number they said it for", async () => {
    m.customer = { ...robin, phone: "+13055550123" };
    expect(await getMyContactPreferences()).toMatchObject({
      offerTexts: false,
      offerTextsPhone: "+1 (305) 555-0123",
    });
    m.customer = yes;
    expect(await getMyContactPreferences()).toMatchObject({ offerTexts: true });
    m.customer = { ...yes, phone: "+17865550123" };
    expect(await getMyContactPreferences()).toMatchObject({ offerTexts: false });
    m.customer = { ...yes, smsOptedOutAt: new Date() };
    expect(await getMyContactPreferences()).toMatchObject({
      offerTexts: false,
      textsStopped: true,
    });
  });

  it("names the account's number when KOS has no other, and none when there is none", async () => {
    expect(await getMyContactPreferences()).toMatchObject({ offerTextsPhone: null });
    m.me = { ...m.me, phoneNumber: "+13055550188" };
    expect(await getMyContactPreferences()).toMatchObject({ offerTextsPhone: "+1 (305) 555-0188" });
    m.customer = null;
    expect(await getMyContactPreferences()).toMatchObject({ offerTextsPhone: "+1 (305) 555-0188" });
  });

  it("saves a yes with the number and the words beside the switch", async () => {
    m.me = { ...m.me, phoneNumber: "+13055550188" };
    await updateMyContactPreferences({ offerTexts: true });
    expect(m.runUseCase.mock.calls).toEqual([
      [
        "findOrCreateCustomer",
        {
          userId: "u-robin",
          name: "Robin",
          phone: "+13055550188",
          source: "account",
          offerTextsConsent: {
            given: true,
            source: "profile settings",
            agreedTo: offerTextsSwitchAgreement("+1 (305) 555-0188"),
          },
        },
        expect.objectContaining({ kind: "GUEST", userId: "u-robin" }),
      ],
    ]);
    expect(offerTextsSwitchAgreement("+1 (305) 555-0188")).toContain(
      "to +1 (305) 555-0188. Consent"
    );
  });

  it("needs a number for a yes, and none for a no", async () => {
    await expect(updateMyContactPreferences({ offerTexts: true })).rejects.toThrow(
      "Add a mobile number to your profile."
    );
    expect(m.runUseCase).not.toHaveBeenCalled();
    await updateMyContactPreferences({ offerTexts: false });
    expect(m.runUseCase).toHaveBeenCalledWith(
      "recordConsent",
      { customerId: "c-robin", kind: "SMS_MARKETING", given: false, source: "profile settings" },
      expect.anything()
    );
  });
});

describe("the rows", () => {
  const form = (over: Partial<ContactPreferences>) =>
    renderToStaticMarkup(
      <NotificationPreferencesForm
        initial={{
          texts: true,
          textsStopped: false,
          marketing: true,
          newsRow: "SWITCH",
          offerTexts: false,
          offerTextsPhone: "+1 (305) 555-0123",
          ...over,
        }}
      />
    );
  const textSwitch = (html: string) =>
    html.match(/<button[^>]*id="offer-texts-consent"[^>]*>/)?.[0];
  const newsSwitch = (html: string) => html.match(/<button[^>]*id="marketing-consent"[^>]*>/)?.[0];

  it("can be pressed once the email is confirmed", () => {
    expect(newsSwitch(form({}))).toContain('aria-checked="true"');
    expect(newsSwitch(form({}))).not.toMatch(/ disabled=""/);
    const waiting = form({ marketing: false, newsRow: "CONFIRM_EMAIL" });
    expect(newsSwitch(waiting)).toMatch(/ disabled=""/);
    expect(waiting).toContain("Confirm your email first.");
  });

  it("is left out where it would change nothing", () => {
    const html = form({ newsRow: "NONE" });
    expect(html).not.toContain("News and offers");
    expect(html).not.toContain("Offers and news by text");
    expect(html).toContain("Texts about your trips");
  });

  it("say what a yes to offers by text means, for which number", () => {
    const html = form({ offerTexts: true });
    expect(textSwitch(html)).toContain('aria-checked="true"');
    expect(textSwitch(html)).not.toMatch(/ disabled=""/);
    expect(html).toContain(textTerms("+1 (305) 555-0123"));
  });

  it("can't be turned on with no number, after STOP, or before the email is confirmed", () => {
    for (const [over, says] of [
      [{ offerTextsPhone: null }, "Add a mobile number to your profile."],
      [{ textsStopped: true }, "Reply START to any of our texts to turn them back on."],
      [{ newsRow: "CONFIRM_EMAIL" }, "Confirm your email first."],
    ] as const) {
      const html = form(over);
      expect(textSwitch(html), says).toMatch(/ disabled=""/);
      expect(html).toContain(says);
      expect(html).not.toContain("Consent is not a condition");
    }
  });
});
