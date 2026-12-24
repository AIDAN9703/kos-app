import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { monthWeeks } from "./components/suite/calendar-grid";

/**
 * The doors in marketing.data.ts, with the database, the flows and the
 * session stood in: who may use them, what they pass on, and the editor's
 * honest audience sizes.
 */
const m = vi.hoisted(() => ({
  user: null as SessionUser | null,
  runUseCase: vi.fn(),
  checkFlow: vi.fn(),
  sliceFlow: vi.fn(),
  audienceSizes: vi.fn(),
  campaignSender: vi.fn(),
  offerAsEmailed: vi.fn(),
  listContacts: vi.fn(),
  marketingStateByEmail: vi.fn(),
  campaign: null as Record<string, unknown> | null,
  refreshFlow: vi.fn(),
  offers: [] as Record<string, unknown>[],
  mailingAddress: "1 Harbor Way, Miami FL" as string | null,
  pending: 0,
  campaigns: [] as Record<string, unknown>[],
  textableSizes: vi.fn(),
  campaignTextResults: vi.fn(),
  textTestFlow: vi.fn(),
  offerTextsAvailable: vi.fn(() => true),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ mailingAddress: m.mailingAddress }),
}));
vi.mock("@/features/app-settings/use-cases", () => ({ updatePolicy: {} }));
vi.mock("@/features/customers/use-cases", () => ({ recordConsent: "recordConsent" }));
vi.mock("@/features/offers/queries/offers.reads", () => ({
  listOffers: async () => m.offers,
  countOfferUses: async () => ({ used: 9, booked: 6 }),
}));
vi.mock("@/features/offers/queries/offer-results.reads", () => ({
  offerMoney: async () => ({ bookedCents: 1_200_000 }),
}));
vi.mock("./campaign-results.flow", () => ({ refreshCampaignResultsFlow: m.refreshFlow }));
vi.mock("./campaign-texts.flow", () => ({
  offerTextsAvailable: m.offerTextsAvailable,
  sendCampaignTextTestFlow: m.textTestFlow,
}));
vi.mock("./queries/campaign-texts.reads", () => ({
  textableSizes: m.textableSizes,
  campaignTextResults: m.campaignTextResults,
}));
vi.mock("./campaigns.flow", () => ({
  cancelScheduledCampaignFlow: vi.fn(),
  sendCampaignFlow: vi.fn(),
  sendCampaignTestFlow: vi.fn(),
}));
vi.mock("./resend-sync.flow", () => ({
  checkUnsubscribesWithResendFlow: m.checkFlow,
  syncResendSliceFlow: m.sliceFlow,
}));
vi.mock("./queries/campaigns.reads", () => ({
  getCampaign: async () => m.campaign,
  listCampaigns: async () => m.campaigns,
  campaignSender: m.campaignSender,
  offerAsEmailed: m.offerAsEmailed,
  countSentWithOffer: async () => 2,
}));
vi.mock("./queries/contacts.reads", () => ({
  contactSummary: async () => ({
    total: 40,
    subscribed: 30,
    unsubscribed: 10,
    sms: { all: 0, bySource: {} },
    pending: 0,
    lists: [
      { source: "booking", subscribed: 20 },
      { source: "import:Boat show", subscribed: 10 },
    ],
    allLists: [
      { source: "booking", subscribed: 20, unsubscribed: 3 },
      { source: "import:Boat show", subscribed: 10, unsubscribed: 0 },
      { source: "import:Asked to stop", subscribed: 0, unsubscribed: 7 },
    ],
  }),
  listContacts: m.listContacts,
  marketingStateByEmail: m.marketingStateByEmail,
  leftOutByEmail: async (_q: unknown, emails: string[]) =>
    new Set(emails.filter((email) => email.startsWith("captain"))),
  audienceSizes: m.audienceSizes,
  pendingCount: async () => m.pending,
}));
vi.mock("./queries/social-posts.reads", () => ({ listSocialPosts: async () => [] }));
vi.mock("./use-cases", () => ({
  createCampaign: "createCampaign",
  planCampaign: "planCampaign",
  duplicateCampaign: "duplicateCampaign",
  cancelCampaignTexts: "cancelCampaignTexts",
  importContacts: "importContacts",
  addToMailingList: "addToMailingList",
  exportMailingList: "exportMailingList",
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      if (!m.user) throw new AccessDenied("Sign in first.", 401);
      if (!rolesCan(m.user.roles, request)) throw new AccessDenied("Not allowed.");
      return m.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const data = await import("./marketing.data");

const staff = (roles: SessionUser["roles"]): SessionUser => ({
  id: "staff-robin",
  email: "robin@kos.test",
  name: "Robin",
  firstName: "Robin",
  lastName: null,
  profileImage: null,
  phoneNumber: null,
  phoneVerified: false,
  emailVerified: true,
  roles,
  isStaff: holdsAdminPortal(roles),
  isAdmin: roles.includes("admin"),
  isSuperAdmin: roles.includes("superadmin"),
  isBroker: roles.includes("broker"),
  isOwner: false,
  isCaptain: false,
  isCrew: false,
});

const ID = "00000000-0000-4000-8000-000000000001";
const robinActor = { kind: "STAFF", userId: "staff-robin", roles: ["marketing"] };

beforeEach(() => {
  vi.clearAllMocks();
  m.user = staff(["marketing"]);
  m.campaign = { id: ID, status: "DRAFT", audience: "ALL", offerId: null };
  m.offers = [];
  m.mailingAddress = "1 Harbor Way, Miami FL";
  m.pending = 0;
  m.campaigns = [];
  m.textableSizes.mockResolvedValue({ all: 9, bySource: { booking: 6 } });
  m.runUseCase.mockResolvedValue({ campaignId: "new-1" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const HOLIDAY = {
  id: "offer-1",
  code: "HOLIDAY",
  name: "Holiday offer",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsAt: new Date("2026-12-20T05:00:00.000Z"),
  endsAt: null,
  status: "LIVE",
  used: 9,
  booked: 6,
};

describe("who may read the calendar and the campaigns", () => {
  it("is whoever sends campaigns", async () => {
    m.user = staff(["broker"]);
    await expect(data.getMarketingCalendar("2026-12")).rejects.toThrow(AccessDenied);
    await expect(data.getRecentCampaigns()).rejects.toThrow(AccessDenied);
    await expect(data.getCampaignOffers()).rejects.toThrow(AccessDenied);
    await expect(data.refreshCampaignResults(ID)).rejects.toThrow(AccessDenied);
    expect(m.refreshFlow).not.toHaveBeenCalled();
  });
});

describe("getRecentCampaigns", () => {
  it("gives the last five that went out, the latest first", async () => {
    const sent = [3, 9, 1, 7, 5, 8].map((day) => ({
      id: `c${day}`,
      status: "SENT",
      sentAt: new Date(`2026-12-0${day}T15:00:00Z`),
    }));
    m.campaigns = [...sent, { id: "draft", status: "DRAFT", sentAt: null }];
    const recent = await data.getRecentCampaigns();
    expect(recent.map((c) => c.id)).toEqual(["c9", "c8", "c7", "c5", "c3"]);
  });
});

describe("getMarketingCalendar", () => {
  it("shows this month for an address that isn't one", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-01T03:00:00Z"), toFake: ["Date"] });
    expect((await data.getMarketingCalendar("2026-10")).calendar.month).toBe("2026-10");
    // Still December in New York.
    expect((await data.getMarketingCalendar("2026-13")).calendar.month).toBe("2026-12");
    expect((await data.getMarketingCalendar(undefined)).calendar.month).toBe("2026-12");
    // Real months, but ones the grid can't draw.
    for (const odd of ["0000-01", "0099-12", "2019-12", "2100-01", "9999-12"]) {
      expect((await data.getMarketingCalendar(odd)).calendar.month).toBe("2026-12");
    }
    for (const edge of ["2020-01", "2099-12"]) {
      const { calendar } = await data.getMarketingCalendar(edge);
      expect(calendar.month).toBe(edge);
      expect(monthWeeks(calendar).length).toBeGreaterThan(3);
    }
    vi.useRealTimers();
  });
});

describe("getCampaignOffers", () => {
  it("gives the ones an email can go out with, without their counts", async () => {
    m.offers = [
      HOLIDAY,
      { ...HOLIDAY, id: "offer-2", openTo: "PICKED" },
      { ...HOLIDAY, id: "offer-3", status: "ENDED" },
    ];
    expect(await data.getCampaignOffers()).toEqual([
      {
        id: "offer-1",
        code: "HOLIDAY",
        name: "Holiday offer",
        gives: "10% off the charter",
        openTo: "ANYONE",
        startsAt: HOLIDAY.startsAt,
        endsAt: null,
        status: "LIVE",
      },
    ]);
  });
});

describe("createCampaign and planCampaign", () => {
  it("starts a draft from the starter it's given", async () => {
    expect(await data.createCampaign({ starter: "HOLIDAY", plannedFor: "2026-12-24" })).toBe(
      "new-1"
    );
    expect(m.runUseCase).toHaveBeenCalledWith(
      "createCampaign",
      { starter: "HOLIDAY", offerId: null, plannedFor: "2026-12-24" },
      robinActor
    );
  });

  it("takes only a real day", async () => {
    await expect(
      data.createCampaign({ starter: "BLANK", plannedFor: "2027-02-30" })
    ).rejects.toThrow("Select a date.");
    await expect(data.planCampaign({ campaignId: ID, day: "soon" })).rejects.toThrow(
      "Select a date."
    );
    await data.planCampaign({ campaignId: ID, day: null });
    expect(m.runUseCase).toHaveBeenCalledExactlyOnceWith(
      "planCampaign",
      { campaignId: ID, day: null },
      robinActor
    );
  });
});

describe("duplicateCampaign", () => {
  it("copies the campaign as the caller, and returns the copy's id", async () => {
    expect(await data.duplicateCampaign(ID)).toBe("new-1");
    expect(m.runUseCase).toHaveBeenCalledWith("duplicateCampaign", { campaignId: ID }, robinActor);
  });

  it("is gated like a new draft, and checks the id", async () => {
    m.user = staff(["ops"]);
    await expect(data.duplicateCampaign(ID)).rejects.toMatchObject({ status: 403 });
    m.user = staff(["marketing"]);
    await expect(data.duplicateCampaign("not-an-id")).rejects.toThrow("This link isn't valid.");
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});

describe("checkUnsubscribesWithResend", () => {
  it("passes on where the last call got to", async () => {
    const result = { checked: 100, newlyUnsubscribed: 2, next: "rc_9", error: null };
    m.checkFlow.mockResolvedValue(result);
    expect(await data.checkUnsubscribesWithResend({ after: "rc_1" })).toEqual(result);
    expect(m.checkFlow).toHaveBeenCalledWith({ after: "rc_1" }, robinActor);
    await data.checkUnsubscribesWithResend(undefined);
    expect(m.checkFlow).toHaveBeenLastCalledWith({ after: null }, robinActor);
  });

  it("needs marketing:send", async () => {
    m.user = staff(["ops"]);
    await expect(data.checkUnsubscribesWithResend({})).rejects.toMatchObject({ status: 403 });
    expect(m.checkFlow).not.toHaveBeenCalled();
  });
});

describe("syncContactsNow", () => {
  it("gives the page the flow's plain words, and Resend's own only to the server log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.sliceFlow.mockResolvedValue({
      result: {
        ok: false,
        counts: { waiting: 3, pushed: 1, unsubscribedInResend: 0, failed: 2 },
        notes: [
          "ro…@example.com: Resend creating a contact failed: Invalid email",
          "Stopped at da…@example.com: Resend updating a contact failed: Too many requests",
        ],
      },
      failedIds: ["c1"],
      page: {
        refused: "ro…@example.com",
        stopped: "The email service is busy. Wait a minute before you retry.",
      },
    });
    const result = await data.syncContactsNow({ skipIds: [] });
    expect(result).toEqual({
      pushed: 1,
      remaining: 0,
      read: 3,
      failedIds: ["c1"],
      refused: "ro…@example.com",
      error: "The email service is busy. Wait a minute before you retry.",
    });
    expect(JSON.stringify(result)).not.toMatch(/Resend|failed:/);
    expect(log).toHaveBeenCalledWith(
      "[marketing] Sync to Resend:",
      expect.stringContaining("Too many requests")
    );
    log.mockRestore();
  });
});

describe("getCampaignEditor", () => {
  it("outside production sizes each list by the test addresses that really get it", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    m.audienceSizes.mockResolvedValue({
      all: 3,
      ready: 2,
      lists: [{ source: "booking", subscribed: 3, ready: 2 }],
    });
    const editor = await data.getCampaignEditor(ID);
    expect(m.audienceSizes).toHaveBeenCalledWith({ name: "db" }, true);
    expect(editor?.audiences).toEqual([
      { value: "ALL", label: "All subscribers", size: 3, ready: 2, texts: 9 },
      { value: "booking", label: "Bookings", size: 3, ready: 2, texts: 6 },
      { value: "import:Boat show", label: "Boat show", size: 0, ready: 0, texts: 0 },
    ]);
    expect(editor?.sentBy).toBeNull();
    expect(editor?.testAddressesOnly).toBe(true);
    expect(m.campaignSender).not.toHaveBeenCalled();
  });

  it("in production counts everyone subscribed, as before", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    m.audienceSizes.mockResolvedValue({
      all: 30,
      ready: 30,
      lists: [
        { source: "booking", subscribed: 20, ready: 20 },
        { source: "import:Boat show", subscribed: 10, ready: 10 },
      ],
    });
    const editor = await data.getCampaignEditor(ID);
    expect(m.audienceSizes).toHaveBeenCalledWith({ name: "db" }, false);
    expect(editor?.audiences.map((a) => a.size)).toEqual([30, 20, 10]);
    expect(editor?.testAddressesOnly).toBe(false);
  });

  it("says who sent or scheduled it", async () => {
    m.audienceSizes.mockResolvedValue({ all: 0, ready: 0, lists: [] });
    m.campaign = { id: ID, status: "SENT", audience: "ALL" };
    const sender = { how: "scheduled", name: "Robin", at: new Date("2026-12-20T15:00:00Z") };
    m.campaignSender.mockResolvedValue(sender);
    expect((await data.getCampaignEditor(ID))?.sentBy).toEqual(sender);
    expect(m.campaignSender).toHaveBeenCalledWith({ name: "db" }, ID);
  });

  it("shows a sent campaign's offer as its email did, and a draft's as it is now", async () => {
    m.audienceSizes.mockResolvedValue({ all: 0, ready: 0, lists: [] });
    const at = new Date("2026-12-20T15:00:00Z");
    m.campaignSender.mockResolvedValue({ how: "sent", name: "Robin", at });
    const offer = { id: "offer-1", endsAt: new Date("2027-01-11T04:59:59.999Z") };
    const emailed = { ...offer, endsAt: new Date("2027-01-05T04:59:59.999Z") };
    m.offerAsEmailed.mockResolvedValue(emailed);
    m.campaign = { id: ID, status: "SENT", audience: "ALL", offer };
    expect((await data.getCampaignEditor(ID))?.campaign.offer).toEqual(emailed);
    expect(m.offerAsEmailed).toHaveBeenCalledExactlyOnceWith({ name: "db" }, offer, at);
    m.campaign = { id: ID, status: "DRAFT", audience: "ALL", offer };
    expect((await data.getCampaignEditor(ID))?.campaign.offer).toEqual(offer);
  });
});

describe("a campaign's SMS", () => {
  beforeEach(() => m.audienceSizes.mockResolvedValue({ all: 0, ready: 0, lists: [] }));

  it("has results only once a campaign with one went out", async () => {
    const results = { sent: 40, delivered: 38, failed: 1, unsubscribed: 2, cancelled: false };
    m.campaignTextResults.mockResolvedValue(results);
    const read = async (status: string, textBody: string) => {
      m.campaign = { id: ID, status, audience: "ALL", offerId: null, textBody };
      return (await data.getCampaignEditor(ID))?.textResults;
    };
    expect(await read("DRAFT", "Boats are open.")).toBeNull();
    expect(await read("SENT", "")).toBeNull();
    expect(m.campaignTextResults).not.toHaveBeenCalled();
    expect(await read("SENT", "Boats are open.")).toEqual(results);
  });

  it("goes as a test only to the number on the sender's own login", async () => {
    m.user = { ...staff(["marketing"]), phoneNumber: "+13055550100" };
    await data.sendCampaignTextTest(ID);
    expect(m.textTestFlow).toHaveBeenCalledExactlyOnceWith(
      { campaignId: ID, phone: "+13055550100" },
      robinActor
    );
    await data.cancelCampaignTexts(ID);
    expect(m.runUseCase).toHaveBeenLastCalledWith(
      "cancelCampaignTexts",
      { campaignId: ID },
      robinActor
    );
    m.user = staff(["ops"]);
    await expect(data.sendCampaignTextTest(ID)).rejects.toMatchObject({ status: 403 });
    await expect(data.cancelCampaignTexts(ID)).rejects.toMatchObject({ status: 403 });
    expect(m.textTestFlow).toHaveBeenCalledOnce();
  });
});

describe("the trips booked with a sent campaign's code", () => {
  beforeEach(() => m.audienceSizes.mockResolvedValue({ all: 0, ready: 0, lists: [] }));

  it("counts them, with how many campaigns share the code, and the money only for who may see it", async () => {
    m.campaign = { id: ID, status: "SENT", audience: "ALL", offerId: "offer-1" };
    expect((await data.getCampaignEditor(ID))?.bookings).toEqual({
      trips: 6,
      bookedCents: null,
      campaigns: 2,
    });
    m.user = staff(["admin"]);
    expect((await data.getCampaignEditor(ID))?.bookings?.bookedCents).toBe(1_200_000);
  });

  it("says nothing before it's sent, or with no code", async () => {
    m.campaign = { id: ID, status: "DRAFT", audience: "ALL", offerId: "offer-1" };
    expect((await data.getCampaignEditor(ID))?.bookings).toBeNull();
    m.campaign = { id: ID, status: "SENT", audience: "ALL", offerId: null };
    expect((await data.getCampaignEditor(ID))?.bookings).toBeNull();
  });
});

describe("getContactSummary", () => {
  it("names every list, the ones where everyone opted out only for the filter", async () => {
    const summary = await data.getContactSummary();
    expect(summary).toMatchObject({ total: 40, subscribed: 30, unsubscribed: 10 });
    expect(summary.lists.map((l) => l.label)).toEqual(["Bookings", "Boat show"]);
    expect(summary.allLists).toContainEqual({
      source: "import:Asked to stop",
      label: "Asked to stop",
      subscribed: 0,
      unsubscribed: 7,
    });
  });
});

describe("previewImport", () => {
  const known = [
    { email: "robin@guests.test", marketingConsentAt: null, marketingUnsubscribedAt: null },
    {
      email: "dana@guests.test",
      marketingConsentAt: null,
      marketingUnsubscribedAt: new Date("2026-02-01"),
    },
  ];
  const emails = [
    "Robin@guests.test",
    "dana@guests.test",
    "sam@guests.test",
    "captain@kos.test",
    "not an address",
  ];

  it("counts who nothing would happen to: in KOS, left out by the rule, already unsubscribed", async () => {
    m.marketingStateByEmail.mockResolvedValue(known);
    expect(await data.previewImport({ mode: "ADD", emails })).toEqual({ unchanged: 2, leftOut: 1 });
    expect(await data.previewImport({ mode: "OPT_OUT", emails })).toEqual({
      unchanged: 1,
      leftOut: 0,
    });
    expect(m.marketingStateByEmail).toHaveBeenCalledWith({ name: "db" }, [
      "robin@guests.test",
      "dana@guests.test",
      "sam@guests.test",
      "captain@kos.test",
    ]);
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("needs marketing:send", async () => {
    m.user = staff(["ops"]);
    await expect(data.previewImport({ mode: "ADD", emails })).rejects.toMatchObject({
      status: 403,
    });
    expect(m.marketingStateByEmail).not.toHaveBeenCalled();
  });
});

describe("importContacts", () => {
  const people = [
    { email: " Robin@Guests.test ", firstName: " Robin ", lastName: "" },
    { email: "robin@guests.test", firstName: "Again" },
    { email: "x@mailinator.com" },
    { email: "abc@reply.boatsetter.com" },
  ];

  it("checks each address again and passes on the ones it can use, once each", async () => {
    m.runUseCase.mockResolvedValue({ changed: 1, unchanged: 0, leftOut: 0 });
    expect(await data.importContacts({ mode: "ADD", list: " Boat  show ", people })).toEqual({
      changed: 1,
      unchanged: 0,
      leftOut: 0,
    });
    expect(m.runUseCase).toHaveBeenCalledWith(
      "importContacts",
      {
        mode: "ADD",
        list: "Boat show",
        people: [{ email: "robin@guests.test", firstName: "Robin", lastName: null }],
      },
      robinActor
    );
  });

  it("keeps a throwaway address that asked not to be emailed", async () => {
    m.runUseCase.mockResolvedValue({ changed: 2, unchanged: 0, leftOut: 0 });
    await data.importContacts({ mode: "OPT_OUT", list: "Asked to stop", people });
    const [, input] = m.runUseCase.mock.calls[0] as [string, { people: { email: string }[] }];
    expect(input.people.map((p) => p.email)).toEqual(["robin@guests.test", "x@mailinator.com"]);
  });

  it("refuses a list name KOS keeps for itself, too many at once, and a way it doesn't know", async () => {
    const one = [{ email: "robin@guests.test" }];
    await expect(
      data.importContacts({ mode: "ADD", list: "Bookings", people: one })
    ).rejects.toThrow(/is a built-in list/);
    await expect(
      data.importContacts({ mode: "ADD", list: "Boat show", people: Array(251).fill(one[0]) })
    ).rejects.toThrow("Send up to 250 contacts at a time.");
    await expect(
      data.importContacts({ mode: "RESUBSCRIBE", list: "Boat show", people: one })
    ).rejects.toBeInstanceOf(Error);
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("needs marketing:send", async () => {
    m.user = staff(["ops"]);
    await expect(
      data.importContacts({ mode: "ADD", list: "Boat show", people })
    ).rejects.toMatchObject({ status: 403 });
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});

describe("addPersonToList", () => {
  it("adds one person as the caller, with only an email needed", async () => {
    m.runUseCase.mockResolvedValue({ result: "ADDED" });
    expect(await data.addPersonToList({ email: " Robin@Guests.test ", name: " " })).toEqual({
      result: "ADDED",
    });
    expect(m.runUseCase).toHaveBeenCalledWith(
      "addToMailingList",
      { email: "robin@guests.test", name: null },
      robinActor
    );
  });

  it("says on the email field why an address can't be used", async () => {
    for (const [email, message] of [
      ["", "Enter an email address."],
      ["robin at guests", "Enter a valid email address."],
      ["robin@mailinator.com", "Disposable and spam addresses can't be added."],
      [
        "abc@reply.boatsetter.com",
        "This is a booking site address. Enter the customer's own email address.",
      ],
    ]) {
      await expect(data.addPersonToList({ email })).rejects.toMatchObject({
        message,
        fieldErrors: { email: [message] },
      });
    }
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("needs marketing:send", async () => {
    m.user = staff(["finance"]);
    await expect(data.addPersonToList({ email: "robin@guests.test" })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("exportMarketingContacts", () => {
  const rows = [
    {
      id: "c1",
      email: "robin@guests.test",
      name: "Robin Shore",
      source: "added",
      status: "SUBSCRIBED",
      smsSubscribed: false,
      marketingConsentAt: null,
      marketingConsentSource: null,
      marketingUnsubscribedAt: null,
      resendSyncedAt: null,
      createdAt: new Date("2026-12-22T15:00:00Z"),
    },
  ];

  it("gives the list as the screen filters it, as the caller, named for the day", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    m.runUseCase.mockResolvedValue(rows);
    const out = await data.exportMarketingContacts({
      search: "robin",
      list: "added",
      filter: "subscribed",
    });
    expect(m.runUseCase).toHaveBeenCalledWith(
      "exportMailingList",
      { text: "robin", source: "added", filter: "subscribed", testAddressesOnly: true },
      robinActor
    );
    expect(out.rows).toBe(1);
    expect(out.fileName).toMatch(/^kos-mailing-list-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(out.csv.split("\r\n").slice(0, 2)).toEqual([
      "Email,First name,Last name,List,Status,SMS status,Date added,Consent source,Date unsubscribed",
      "robin@guests.test,Robin,Shore,Added manually,Subscribed,,2026-12-22,,",
    ]);
  });

  it("checks access itself: no marketing:send, no file", async () => {
    for (const roles of [["ops"], ["finance"], ["broker"]] as SessionUser["roles"][]) {
      m.user = staff(roles);
      await expect(data.exportMarketingContacts({})).rejects.toMatchObject({ status: 403 });
    }
    m.user = null;
    await expect(data.exportMarketingContacts({})).rejects.toMatchObject({ status: 401 });
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("refuses a view it doesn't know", async () => {
    await expect(data.exportMarketingContacts({ filter: "everyone" })).rejects.toBeInstanceOf(
      Error
    );
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});
