import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The welcome-email step with its reads and the send replaced. Who peopleToWelcome picks is test/db/welcome-email.test.ts. */
const m = vi.hoisted(() => ({
  getWelcomeSettings: vi.fn(),
  peopleToWelcome: vi.fn(),
  getOfferSummary: vi.fn(),
  sendMessage: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { fake: "db" } }));
vi.mock("@/features/marketing/queries/welcome.reads", () => ({
  getWelcomeSettings: m.getWelcomeSettings,
  peopleToWelcome: m.peopleToWelcome,
}));
vi.mock("@/features/offers/queries/offers.reads", () => ({ getOfferSummary: m.getOfferSummary }));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));

import { WELCOME_WORDS } from "@/features/marketing/domain/welcome-email";
import { welcomeEmails } from "./welcome-email";

const NOW = new Date("2026-12-23T15:00:00Z");
const ADDRESS = "1 Test Dock, Miami, FL 33101";
const ROBIN = {
  customerId: "0b9e4f2c-5d1a-4c3e-9f7b-1a2b3c4d5e6f",
  email: "robin@resend.dev",
  name: "Robin Reef",
};
const DANA = {
  customerId: "0b9e4f2c-5d1a-4c3e-9f7b-1a2b3c4d5e70",
  email: "dana@resend.dev",
  name: "dana",
};
const HOLIDAY = {
  id: "offer-1",
  code: "HOLIDAY",
  name: "Holidays",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsAt: new Date("2026-12-01T05:00:00Z"),
  endsAt: new Date("2027-01-05T04:59:59Z"),
  status: "LIVE",
};

/** The people due: the list, then each one asked about again right before the send. */
function due(people: (typeof ROBIN)[], gone: string[] = []): void {
  m.peopleToWelcome.mockImplementation(async (_q: unknown, f: { customerId?: string }) =>
    f.customerId === undefined
      ? people
      : people.filter((p) => p.customerId === f.customerId && !gone.includes(p.customerId))
  );
}
const on = (over: Record<string, unknown> = {}) =>
  m.getWelcomeSettings.mockResolvedValue({
    onAt: new Date("2026-12-20T00:00:00Z"),
    offerId: null,
    words: WELCOME_WORDS,
    mailingAddress: ADDRESS,
    ...over,
  });
const sent = () => m.sendMessage.mock.calls.map(([message]) => message);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("VERCEL_ENV", "production");
  // The live site signs unsubscribe links with it, and refuses to without one.
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret");
  m.sendMessage.mockResolvedValue("sent");
  m.getOfferSummary.mockResolvedValue(HOLIDAY);
  on();
  due([ROBIN]);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the welcome-email step (rule 14.6)", () => {
  it("writes to each person once, under their own key, as marketing", async () => {
    due([ROBIN, DANA]);
    expect(await welcomeEmails(NOW)).toEqual({
      ok: true,
      counts: { errors: 0, candidates: 2, notDue: 0, sent: 2 },
    });
    const [robin, dana] = sent();
    expect(robin).toMatchObject({
      dedupeKey: `welcome:${ROBIN.customerId}`,
      channel: "EMAIL",
      template: "guest.welcome",
      to: { address: "robin@resend.dev", name: "Robin Reef" },
      audience: "guest",
      links: { customerId: ROBIN.customerId },
      requireConsent: "marketing",
      data: { firstName: "Robin", offer: null, mailingAddress: ADDRESS },
    });
    expect(robin.data.unsubscribe.page).toMatch(/^https:\/\/kos\.test\/unsubscribe\/.{44}$/);
    expect(robin.data.unsubscribe.page).not.toBe(dana.data.unsubscribe.page);
    // "dana" only stands in for a name: an account made with an emailed code is called that.
    expect(dana.data.firstName).toBe("there");
  });

  it("sends the words the team saved", async () => {
    const words = { ...WELCOME_WORDS, subject: "Welcome aboard" };
    on({ words });
    await welcomeEmails(NOW);
    expect(sent()[0].data.words).toEqual(words);
  });

  it("sends nothing, and reads nobody, while it's off or there's no mailing address", async () => {
    for (const settings of [{ onAt: null }, { mailingAddress: null }, { mailingAddress: "  " }]) {
      on(settings);
      expect((await welcomeEmails(NOW)).counts).toMatchObject({ candidates: 0 });
    }
    expect(m.peopleToWelcome).not.toHaveBeenCalled();
    expect(m.sendMessage).not.toHaveBeenCalled();
  });

  it("carries the offer while it works, and goes without it once it doesn't", async () => {
    on({ offerId: "offer-1" });
    await welcomeEmails(NOW);
    expect(sent()[0].data.offer).toEqual({
      code: "HOLIDAY",
      gives: "10% off the charter",
      bookBy: "Mon, Jan 4",
    });
    for (const change of [
      { status: "TURNED_OFF" },
      { status: "ENDED" },
      { status: "USED_UP" },
      { status: "COMING_UP" },
      { openTo: "PICKED" },
    ]) {
      m.sendMessage.mockClear();
      m.getOfferSummary.mockResolvedValue({ ...HOLIDAY, ...change });
      expect((await welcomeEmails(NOW)).counts).toMatchObject({ sent: 1 });
      expect(sent()[0].data.offer, JSON.stringify(change)).toBeNull();
    }
  });

  it("leaves out someone who unsubscribed or started booking since the list was read", async () => {
    due([ROBIN, DANA], [ROBIN.customerId]);
    expect((await welcomeEmails(NOW)).counts).toMatchObject({ candidates: 2, notDue: 1, sent: 1 });
    expect(sent().map((x) => x.to.address)).toEqual(["dana@resend.dev"]);
  });

  it("goes on after one that failed, and shows the run as failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    due([ROBIN, DANA]);
    m.sendMessage.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("failed");
    const run = await welcomeEmails(NOW);
    expect(run).toMatchObject({ ok: false, counts: { errors: 1, failed: 1 } });
    // The note is shown in Settings > Automations: an id, never an address.
    expect(JSON.stringify(run)).not.toContain("@");
  });

  it("asks for test addresses only off the live site", async () => {
    await welcomeEmails(NOW);
    expect(m.peopleToWelcome.mock.calls.map(([, f]) => f.testAddressesOnly)).toEqual([
      false,
      false,
    ]);
    m.peopleToWelcome.mockClear();
    vi.stubEnv("VERCEL_ENV", "preview");
    await welcomeEmails(NOW);
    expect(m.peopleToWelcome.mock.calls.map(([, f]) => f.testAddressesOnly)).toEqual([true, true]);
  });
});
