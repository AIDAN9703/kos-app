import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";

/**
 * The campaign doors in marketing.data.ts, with the database, the flows and
 * the session stood in: who may use them, what they pass on, and the
 * editor's honest audience sizes.
 */
const m = vi.hoisted(() => ({
  user: null as SessionUser | null,
  runUseCase: vi.fn(),
  checkFlow: vi.fn(),
  sliceFlow: vi.fn(),
  audienceSizes: vi.fn(),
  campaignSender: vi.fn(),
  campaign: null as Record<string, unknown> | null,
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ mailingAddress: "1 Harbor Way, Miami FL" }),
}));
vi.mock("@/features/app-settings/use-cases", () => ({ updatePolicy: {} }));
vi.mock("@/features/customers/use-cases", () => ({ recordConsent: {} }));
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
  listCampaigns: async () => [],
  campaignSender: m.campaignSender,
}));
vi.mock("./queries/contacts.reads", () => ({
  contactSummary: async () => ({
    total: 40,
    subscribed: 30,
    pending: 0,
    lists: [
      { source: "booking", subscribed: 20 },
      { source: "import:Boat show", subscribed: 10 },
    ],
  }),
  audienceSizes: m.audienceSizes,
  pendingCount: async () => 0,
}));
vi.mock("./use-cases", () => ({
  createCampaign: "createCampaign",
  duplicateCampaign: "duplicateCampaign",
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
  m.campaign = { id: ID, status: "DRAFT", audience: "ALL" };
  m.runUseCase.mockResolvedValue({ campaignId: "new-1" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createCampaign", () => {
  it("starts a draft with an empty name", async () => {
    expect(await data.createCampaign()).toBe("new-1");
    expect(m.runUseCase).toHaveBeenCalledWith("createCampaign", { name: "" }, robinActor);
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
    await expect(data.duplicateCampaign("not-an-id")).rejects.toThrow("That id isn't valid.");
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
      lists: [{ source: "booking", subscribed: 3 }],
    });
    const editor = await data.getCampaignEditor(ID);
    expect(m.audienceSizes).toHaveBeenCalledWith({ name: "db" }, true);
    expect(editor?.audiences).toEqual([
      { value: "ALL", label: "Everyone", size: 3 },
      { value: "booking", label: "Bookings", size: 3 },
      { value: "import:Boat show", label: "Boat show", size: 0 },
    ]);
    expect(editor?.sentBy).toBeNull();
    expect(editor?.testAddressesOnly).toBe(true);
    expect(m.campaignSender).not.toHaveBeenCalled();
  });

  it("in production counts everyone subscribed, as before", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    m.audienceSizes.mockResolvedValue({
      all: 30,
      lists: [
        { source: "booking", subscribed: 20 },
        { source: "import:Boat show", subscribed: 10 },
      ],
    });
    const editor = await data.getCampaignEditor(ID);
    expect(m.audienceSizes).toHaveBeenCalledWith({ name: "db" }, false);
    expect(editor?.audiences.map((a) => a.size)).toEqual([30, 20, 10]);
    expect(editor?.testAddressesOnly).toBe(false);
  });

  it("says who sent or scheduled it", async () => {
    m.audienceSizes.mockResolvedValue({ all: 0, lists: [] });
    m.campaign = { id: ID, status: "SENT", audience: "ALL" };
    const sender = { how: "scheduled", name: "Robin", at: new Date("2026-12-20T15:00:00Z") };
    m.campaignSender.mockResolvedValue(sender);
    expect((await data.getCampaignEditor(ID))?.sentBy).toEqual(sender);
    expect(m.campaignSender).toHaveBeenCalledWith({ name: "db" }, ID);
  });
});
