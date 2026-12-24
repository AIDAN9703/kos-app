import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffActor } from "@/shared/lib/auth/actor";

/** The step that texts campaigns, against a fake sender, Resend and queue of people. */
const m = vi.hoisted(() => ({
  setUp: vi.fn(),
  sendMessage: vi.fn(),
  sendNow: vi.fn(),
  broadcast: vi.fn(),
  runUseCase: vi.fn(),
  /** Campaigns whose texts are due, people of each still to text, and people to confirm. */
  due: [] as Record<string, unknown>[],
  people: [] as string[],
  toConfirm: [] as string[],
  /** Whether the campaign may still be texted, asked before each one. */
  open: vi.fn(),
  campaign: {} as Record<string, unknown>,
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage, sendNow: m.sendNow }));
vi.mock("@/shared/lib/services/twilio.service", () => ({ offerTextsAreSetUp: m.setUp }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("./resend-marketing.service", () => ({ getBroadcastState: m.broadcast }));
vi.mock("./use-cases", () => ({ finishCampaignTexts: "finishCampaignTexts" }));
vi.mock("./queries/campaigns.reads", () => ({ getCampaign: async () => m.campaign }));
vi.mock("./queries/campaign-texts.reads", () => {
  const person = (digits: string) => ({
    customerId: `cust-${digits}`,
    name: "Robin",
    phone: `+1${digits}`,
    digits,
  });
  return {
    campaignsToText: async () => m.due,
    campaignTextKey: (id: string, digits: string) => `campaign_text:${id}:${digits}`,
    textsOnKey: (digits: string) => `offer_texts_on:${digits}`,
    isTextOpen: m.open,
    nextToText: async (_q: unknown, _c: unknown, limit: number) =>
      m.people.slice(0, limit).map(person),
    peopleToConfirm: async (_q: unknown, limit: number) => m.toConfirm.slice(0, limit).map(person),
  };
});

const { campaignTextsFlow, offerTextsAvailable, sendCampaignTextTestFlow } = await import(
  "./campaign-texts.flow"
);

/** 3 PM in Miami on Wed, Dec 23, 2026; the texts have been due since noon. */
const NOW = new Date("2026-12-23T20:00:00Z");
const DUE = new Date("2026-12-23T17:00:00Z");
const [ONE, TWO, THREE] = ["3055550101", "3055550102", "3055550103"];
const texted = () => m.sendMessage.mock.calls.map(([message]) => message.dedupeKey);
const finished = () => m.runUseCase.mock.calls.map(([, input]) => input.campaignId);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW });
  vi.stubEnv("VERCEL_ENV", "production");
  m.setUp.mockReturnValue(true);
  m.open.mockResolvedValue(true);
  m.broadcast.mockResolvedValue({ status: "sent" });
  m.due = [{ id: "camp-1", audience: "ALL", textDueAt: DUE, resendBroadcastId: "b_1" }];
  m.people = [ONE, TWO, THREE];
  m.toConfirm = [];
  m.campaign = { id: "camp-1", textBody: "Boats are open.", offer: null };
  // Everyone tried leaves the queue, as their message row takes them out of it.
  const taken = (result: string) => async (message: { dedupeKey: string }) => {
    m.people = m.people.filter((digits) => !message.dedupeKey.endsWith(digits));
    return result;
  };
  m.sendMessage.mockImplementation(taken("sent"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const counts = (o: Record<string, number>) =>
  expect.objectContaining({ signedUp: 0, sent: 0, notSent: 0, finished: 0, waiting: 0, ...o });

describe("offerTextsAvailable", () => {
  it("is always so off the live site, and on it once the service is connected", () => {
    m.setUp.mockReturnValue(false);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(offerTextsAvailable()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(offerTextsAvailable()).toBe(false);
    m.setUp.mockReturnValue(true);
    expect(offerTextsAvailable()).toBe(true);
  });
});

describe("campaignTextsFlow", () => {
  it("texts everyone once the email went, and the campaign is done", async () => {
    expect(await campaignTextsFlow(NOW)).toEqual({
      ok: true,
      counts: counts({ sent: 3, finished: 1 }),
    });
    expect(m.sendMessage).toHaveBeenNthCalledWith(1, {
      dedupeKey: `campaign_text:camp-1:${ONE}`,
      channel: "SMS",
      template: "guest.campaign_text",
      data: { text: "KOS Yachts: Boats are open.\nReply STOP to opt out." },
      to: { address: `+1${ONE}`, name: "Robin" },
      audience: "guest",
      links: { customerId: `cust-${ONE}`, campaignId: "camp-1" },
      requireConsent: "sms_marketing",
      validSeconds: 4 * 3600,
    });
    expect(m.runUseCase).toHaveBeenCalledExactlyOnceWith(
      "finishCampaignTexts",
      { campaignId: "camp-1" },
      { kind: "SYSTEM", reason: "campaign-texts" },
      { now: NOW }
    );
  });

  it("does nothing off the live site, or before SMS is connected", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await campaignTextsFlow(NOW)).toEqual({ ok: true, counts: counts({}) });
    vi.stubEnv("VERCEL_ENV", "production");
    m.setUp.mockReturnValue(false);
    expect(await campaignTextsFlow(NOW)).toEqual({ ok: true, counts: counts({}) });
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("waits until Resend says the email went", async () => {
    for (const state of [{ status: "scheduled" }, { status: "sending" }, null]) {
      m.broadcast.mockResolvedValue(state);
      expect(await campaignTextsFlow(NOW)).toEqual({ ok: true, counts: counts({ waiting: 1 }) });
    }
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(finished()).toEqual([]);
  });

  it("sends nothing outside the hours, and ends a campaign whose day is over", async () => {
    // Due today, before noon.
    m.due = [{ ...m.due[0], textDueAt: new Date("2026-12-23T15:00:00Z") }];
    expect(await campaignTextsFlow(new Date("2026-12-23T16:00:00Z"))).toEqual({
      ok: true,
      counts: counts({}),
    });
    // The morning after.
    expect(await campaignTextsFlow(new Date("2026-12-24T18:00:00Z"))).toEqual({
      ok: true,
      counts: counts({ finished: 1 }),
    });
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(finished()).toEqual(["camp-1"]);
  });

  it("stops the run when Twilio didn't take one, and leaves the rest for the next", async () => {
    m.sendMessage.mockResolvedValueOnce("sent").mockResolvedValueOnce("failed");
    m.toConfirm = [];
    const result = await campaignTextsFlow(NOW);
    expect(result).toEqual({
      ok: false,
      counts: counts({ sent: 1 }),
      notes: [
        "Twilio didn't take a text of campaign camp-1. See the message's error. The next run carries on.",
      ],
    });
    expect(texted()).toHaveLength(2);
    expect(finished()).toEqual([]);
  });

  it("goes on past a number that can't get texts, and someone who just said STOP", async () => {
    const queue = m.sendMessage.getMockImplementation()!;
    const results = ["refused", "skipped", "sent"];
    m.sendMessage.mockImplementation(async (message) => {
      await queue(message);
      return results.shift();
    });
    expect(await campaignTextsFlow(NOW)).toEqual({
      ok: true,
      counts: counts({ sent: 1, notSent: 2, finished: 1 }),
    });
  });

  it("holds at once when it's cancelled halfway", async () => {
    m.open.mockResolvedValueOnce(true).mockResolvedValue(false);
    expect(await campaignTextsFlow(NOW)).toEqual({ ok: true, counts: counts({ sent: 1 }) });
    expect(texted()).toEqual([`campaign_text:camp-1:${ONE}`]);
    expect(finished()).toEqual([]);
  });

  it("stops at closing time in the middle of a run", async () => {
    const queue = m.sendMessage.getMockImplementation()!;
    m.sendMessage.mockImplementation(async (message) => {
      vi.advanceTimersByTime(20 * 60_000);
      return queue(message);
    });
    // 7:30 PM: the first may still arrive by 8, the second no longer.
    const late = new Date("2026-12-24T00:30:00Z");
    vi.setSystemTime(late);
    expect(await campaignTextsFlow(late)).toEqual({ ok: true, counts: counts({ sent: 1 }) });
    expect(m.sendMessage.mock.calls[0][0].validSeconds).toBe(30 * 60);
  });

  it("drops the texts of a code that stopped working since the email", async () => {
    m.campaign = {
      ...m.campaign,
      offer: {
        code: "HOLIDAY",
        gives: "10% off the charter",
        openTo: "ANYONE",
        startsAt: new Date("2026-12-20T05:00:00Z"),
        endsAt: null,
        status: "USED_UP",
      },
    };
    expect(await campaignTextsFlow(NOW)).toEqual({ ok: true, counts: counts({ finished: 1 }) });
    expect(m.sendMessage).not.toHaveBeenCalled();
  });

  it("first tells new subscribers they're signed up, counted in the same run", async () => {
    m.toConfirm = ["3055550199"];
    expect(await campaignTextsFlow(NOW)).toEqual({
      ok: true,
      counts: counts({ signedUp: 1, sent: 3, finished: 1 }),
    });
    expect(m.sendMessage.mock.calls[0][0]).toMatchObject({
      dedupeKey: "offer_texts_on:3055550199",
      template: "guest.offer_texts_on",
      requireConsent: "sms_marketing",
    });
    expect(m.sendMessage.mock.calls[0][0].links).toEqual({ customerId: "cust-3055550199" });
  });

  it("sends 100 a run, and isn't done while someone is left", async () => {
    m.people = Array.from({ length: 130 }, (_, i) => String(3055550000 + i));
    expect(await campaignTextsFlow(NOW)).toEqual({ ok: true, counts: counts({ sent: 100 }) });
    expect(finished()).toEqual([]);
    expect(await campaignTextsFlow(NOW)).toEqual({
      ok: true,
      counts: counts({ sent: 30, finished: 1 }),
    });
  });
});

describe("sendCampaignTextTestFlow", () => {
  const robin: StaffActor = { kind: "STAFF", userId: "staff-robin", roles: ["marketing"] };
  const test = (phone: string | null = "(305) 555-0100", actor = robin) =>
    sendCampaignTextTestFlow({ campaignId: "camp-1", phone }, actor);
  beforeEach(() => m.sendNow.mockResolvedValue(true));

  it("goes to the sender's own phone, as saved, with no guest or campaign on it", async () => {
    await test();
    expect(m.sendNow).toHaveBeenCalledExactlyOnceWith({
      channel: "SMS",
      template: "guest.campaign_text",
      data: { text: "KOS Yachts: Boats are open.\nReply STOP to opt out." },
      to: { address: "+13055550100" },
      audience: "team",
      links: {},
    });
  });

  it("says why it can't go", async () => {
    await expect(test(null)).rejects.toThrow("Add a mobile number to your profile.");
    await expect(test(undefined, { ...robin, roles: ["ops"] })).rejects.toMatchObject({
      status: 403,
    });
    m.setUp.mockReturnValue(false);
    await expect(test()).rejects.toThrow("SMS isn't connected yet.");
    vi.stubEnv("VERCEL_ENV", "preview");
    await expect(test()).rejects.toThrow("Text messages can't be sent from this test site.");
    m.campaign = { ...m.campaign, textBody: "See example.com" };
    await expect(test()).rejects.toThrow("Remove example.com.");
    m.campaign = { ...m.campaign, textBody: " " };
    await expect(test()).rejects.toThrow("Enter a message.");
    expect(m.sendNow).not.toHaveBeenCalled();
  });

  it("says so when Twilio rejects it", async () => {
    m.sendNow.mockResolvedValue(false);
    await expect(test()).rejects.toThrow("Twilio, the text service, rejected this message.");
  });
});
