import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContactPreferences } from "./profile.types";

/** The News row of Account settings: whose switch it is, and when there is none to press. */
const m = vi.hoisted(() => ({
  me: {} as Record<string, unknown>,
  customer: null as Record<string, unknown> | null,
  worksWithKos: false,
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
}));
vi.mock("@/features/customers/use-cases", () => ({}));
vi.mock("@/features/marketing/queries/contacts.reads", () => ({
  marketingStanding: async () => ({ whyNot: null, worksWithKos: m.worksWithKos }),
}));
vi.mock("@/features/profile/profile.service", () => ({}));
vi.mock("@/features/profile/use-cases", () => ({}));
vi.mock("@/features/profile/account.actions", () => ({ updateContactPreferences: vi.fn() }));

const { getMyContactPreferences } = await import("./profile.data");
const { NotificationPreferencesForm } = await import(
  "./components/settings/NotificationPreferencesForm"
);

const robin = {
  brokerId: null,
  smsConsentAt: null,
  smsOptedOutAt: null,
  marketingConsentAt: null,
  marketingConsentSource: null,
  marketingUnsubscribedAt: null,
};

beforeEach(() => {
  m.me = { id: "u-robin", roles: ["customer"], isOwner: false, emailVerified: true };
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

describe("the News row", () => {
  const form = (over: Partial<ContactPreferences>) =>
    renderToStaticMarkup(
      <NotificationPreferencesForm
        initial={{
          texts: true,
          textsStopped: false,
          marketing: true,
          newsRow: "SWITCH",
          ...over,
        }}
      />
    );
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
    expect(html).toContain("Texts about your trips");
  });
});
