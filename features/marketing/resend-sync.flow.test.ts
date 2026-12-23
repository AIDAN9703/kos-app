import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  class ResendCallError extends Error {
    constructor(
      readonly statusCode: number | null,
      message: string
    ) {
      super(message);
    }
    get retryable() {
      return this.statusCode === null || this.statusCode === 429 || this.statusCode >= 500;
    }
  }
  return {
    ResendCallError,
    pendingForResend: vi.fn(),
    syncedSubscribersByEmail: vi.fn(),
    pushContact: vi.fn(),
    unsubscribeContact: vi.fn(),
    takeOffLists: vi.fn(),
    forgetInResendFlow: vi.fn(),
    findCustomerByEmail: vi.fn(),
    listEveryoneContacts: vi.fn(),
    followScheduledCampaignsFlow: vi.fn(),
    runUseCase: vi.fn(),
    claimJobRun: vi.fn(),
    finishJobRun: vi.fn(),
    production: true,
  };
});

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({
  runUseCase: m.runUseCase,
  inTransaction: (work: (tx: unknown) => Promise<unknown>) => work({ name: "tx" }),
}));
vi.mock("@/features/jobs/queries/job-runs.writes", () => ({
  claimJobRun: m.claimJobRun,
  finishJobRun: m.finishJobRun,
}));
vi.mock("./queries/contacts.reads", () => ({
  pendingForResend: m.pendingForResend,
  syncedSubscribersByEmail: m.syncedSubscribersByEmail,
}));
vi.mock("./resend-marketing.service", () => ({
  listEveryoneContacts: m.listEveryoneContacts,
  pushContact: m.pushContact,
  unsubscribeContact: m.unsubscribeContact,
  takeOffLists: m.takeOffLists,
  ResendCallError: m.ResendCallError,
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  findCustomerByEmail: m.findCustomerByEmail,
}));
vi.mock("@/features/customers/use-cases/forget-in-resend.flow", () => ({
  forgetInResendFlow: m.forgetInResendFlow,
}));
vi.mock("./campaigns.flow", () => ({
  followScheduledCampaignsFlow: m.followScheduledCampaignsFlow,
}));
vi.mock("./use-cases", () => ({
  recordOffLists: "recordOffLists",
  recordResendSync: "recordResendSync",
}));
vi.mock("./marketing.config", () => ({
  marketingIsProduction: () => m.production,
  TEST_ADDRESS_DOMAIN: "@resend.dev",
}));

import type { StaffActor } from "@/shared/lib/auth/actor";
import {
  checkUnsubscribesWithResendFlow,
  EMAIL_SERVICE_BUSY,
  SYNC_FAILED,
  SYNC_RUNNING,
  syncCustomersToResendFlow,
  syncResendSliceFlow,
} from "./resend-sync.flow";

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  email: `${id}@x.com`,
  name: "Ana",
  source: "booking",
  action: "SUBSCRIBE",
  resendContactId: null,
  reconsented: false,
  updatedAt: new Date("2026-10-02"),
  ...over,
});

const NO_CAMPAIGNS = { checked: 0, sent: 0, backToDraft: 0, waiting: 0, failed: 0 };
const CAMPAIGN_COUNTS = {
  campaignsChecked: 0,
  campaignsSent: 0,
  campaignsBackToDraft: 0,
  campaignsWaiting: 0,
  campaignsFailed: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.production = true;
  m.pushContact.mockResolvedValue({ resendContactId: "rc", unsubscribedInResend: false });
  m.unsubscribeContact.mockImplementation(
    async (c: { resendContactId: string }) => c.resendContactId
  );
  m.takeOffLists.mockResolvedValue(undefined);
  m.forgetInResendFlow.mockResolvedValue(undefined);
  m.findCustomerByEmail.mockResolvedValue(null);
  m.runUseCase.mockResolvedValue({ synced: true });
  m.claimJobRun.mockResolvedValue({ claimed: true, id: "run-1" });
  m.finishJobRun.mockResolvedValue(undefined);
  m.followScheduledCampaignsFlow.mockResolvedValue({ ok: true, counts: NO_CAMPAIGNS });
});

describe("syncCustomersToResendFlow", () => {
  it("tells Resend about each waiting customer and records it, in the order they wait", async () => {
    m.pendingForResend.mockResolvedValue([
      row("b", { action: "UNSUBSCRIBE", resendContactId: "rc_b" }),
      row("a"),
    ]);
    const result = await syncCustomersToResendFlow();
    expect(m.pendingForResend).toHaveBeenCalledWith(
      { name: "db" },
      { limit: 1000, testAddressesOnly: false }
    );
    expect(m.unsubscribeContact.mock.calls).toEqual([
      [{ resendContactId: "rc_b", email: "b@x.com" }],
    ]);
    expect(m.pushContact.mock.calls).toEqual([
      [
        {
          email: "a@x.com",
          name: "Ana",
          source: "booking",
          resendContactId: null,
          reconsented: false,
        },
      ],
    ]);
    const record = (customerId: string, resendContactId: string) => [
      "recordResendSync",
      {
        customerId,
        readUpdatedAt: new Date("2026-10-02"),
        resendContactId,
        unsubscribedInResend: false,
        reconsented: false,
      },
      { kind: "SYSTEM", reason: "resend-sync" },
    ];
    expect(m.runUseCase.mock.calls).toEqual([record("b", "rc_b"), record("a", "rc")]);
    expect(result).toEqual({
      ok: true,
      counts: {
        waiting: 2,
        pushed: 2,
        takenOff: 0,
        unsubscribedInResend: 0,
        changedMeanwhile: 0,
        deleted: 0,
        failed: 0,
        left: 0,
        ...CAMPAIGN_COUNTS,
      },
    });
  });

  it("takes someone the rule leaves out off the lists, and never unsubscribes them", async () => {
    m.pendingForResend.mockResolvedValue([
      // A new captain, and someone whose address was cleared.
      row("a", { action: "TAKE_OUT", resendContactId: "rc_a" }),
      row("b", { action: "TAKE_OUT", resendContactId: "rc_b", email: null }),
    ]);
    const result = await syncCustomersToResendFlow();
    expect(m.takeOffLists.mock.calls).toEqual([
      [{ resendContactId: "rc_a", email: "a@x.com" }],
      [{ resendContactId: "rc_b", email: null }],
    ]);
    expect(m.runUseCase.mock.calls.map(([useCase, input]) => [useCase, input])).toEqual([
      ["recordOffLists", { customerId: "a", resendContactId: "rc_a" }],
      ["recordOffLists", { customerId: "b", resendContactId: "rc_b" }],
    ]);
    expect(m.pushContact).not.toHaveBeenCalled();
    expect(m.unsubscribeContact).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, counts: { takenOff: 2, pushed: 0 } });
  });

  it("passes on an unsubscribe whose address was cleared since", async () => {
    m.pendingForResend.mockResolvedValue([
      row("a", { action: "UNSUBSCRIBE", resendContactId: "rc_a", email: null }),
    ]);
    const result = await syncCustomersToResendFlow();
    expect(m.unsubscribeContact).toHaveBeenCalledWith({ resendContactId: "rc_a", email: null });
    expect(result).toMatchObject({ ok: true, counts: { pushed: 1 } });

    // With no address to mask, a refusal names Resend's contact in the notes and nobody on the page.
    m.unsubscribeContact.mockRejectedValueOnce(new m.ResendCallError(422, "Invalid"));
    const refused = await syncResendSliceFlow({ limit: 40 });
    expect(refused.result.notes).toEqual(["contact rc_a: Invalid"]);
    expect(refused.page).toEqual({ refused: null, stopped: null });
  });

  it("takes a guest deleted meanwhile out of Resend again, and carries on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.pendingForResend.mockResolvedValue([row("a"), row("b"), row("c")]);
    m.pushContact
      .mockResolvedValueOnce({ resendContactId: "rc_a", unsubscribedInResend: false })
      .mockResolvedValueOnce({ resendContactId: "rc_b", unsubscribedInResend: false });
    m.runUseCase
      .mockResolvedValueOnce({ synced: false, gone: true })
      .mockResolvedValueOnce({ synced: false, gone: true });
    m.forgetInResendFlow
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Resend still has a deleted guest's contact (rc_b): busy"));
    const { result, page } = await syncResendSliceFlow({ limit: 40 });
    expect(m.forgetInResendFlow.mock.calls).toEqual([
      [{ resendContactId: "rc_a", email: "a@x.com" }],
      [{ resendContactId: "rc_b", email: "b@x.com" }],
    ]);
    // One is gone, one has to be removed by hand, and the last still went.
    expect(result.counts).toMatchObject({ deleted: 1, failed: 1, pushed: 1, left: 0 });
    expect(result.notes).toEqual(["Resend still has a deleted guest's contact (rc_b): busy"]);
    expect(page.stopped).toBeNull();
  });

  it("keeps the contact when the list's record was joined to a guest's meanwhile", async () => {
    m.pendingForResend.mockResolvedValue([row("a")]);
    m.runUseCase.mockResolvedValueOnce({ synced: false, gone: true });
    m.findCustomerByEmail.mockResolvedValue({ id: "guest", email: "a@x.com" });
    const result = await syncCustomersToResendFlow();
    expect(m.findCustomerByEmail).toHaveBeenCalledWith({ name: "db" }, "a@x.com");
    expect(m.forgetInResendFlow).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, counts: { deleted: 1, failed: 0 } });
  });

  it("also has scheduled campaigns follow Resend, and only this job does", async () => {
    const now = new Date("2026-12-22T15:30:00.000Z");
    m.pendingForResend.mockResolvedValue([]);
    m.followScheduledCampaignsFlow.mockResolvedValue({
      ok: false,
      counts: { checked: 2, sent: 1, backToDraft: 0, waiting: 0, failed: 1 },
      notes: ["Stopped checking campaigns: Too many requests. The next run carries on."],
    });
    const result = await syncCustomersToResendFlow(now);
    expect(m.followScheduledCampaignsFlow).toHaveBeenCalledWith(now);
    expect(result.ok).toBe(false);
    expect(result.counts).toMatchObject({
      waiting: 0,
      campaignsChecked: 2,
      campaignsSent: 1,
      campaignsFailed: 1,
    });
    expect(result.notes).toEqual([
      "Stopped checking campaigns: Too many requests. The next run carries on.",
    ]);

    m.followScheduledCampaignsFlow.mockClear();
    await syncResendSliceFlow({ limit: 40 });
    expect(m.followScheduledCampaignsFlow).not.toHaveBeenCalled();
  });

  it("still syncs contacts when checking campaigns throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.pendingForResend.mockResolvedValue([row("a")]);
    m.followScheduledCampaignsFlow.mockRejectedValue(new Error("database is down"));
    const result = await syncCustomersToResendFlow();
    expect(m.pushContact).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    expect(result.counts).toMatchObject({ pushed: 1, campaignsFailed: 1 });
    expect(result.notes).toEqual(["Checking scheduled campaigns failed: database is down"]);
  });

  it("pushes only test addresses outside production", async () => {
    m.production = false;
    m.pendingForResend.mockResolvedValue([]);
    await syncCustomersToResendFlow();
    expect(m.pendingForResend).toHaveBeenCalledWith(
      { name: "db" },
      { limit: 1000, testAddressesOnly: true }
    );
  });

  it("carries on past a contact Resend refuses, and stops at a rate limit", async () => {
    m.pendingForResend.mockResolvedValue([row("a"), row("b"), row("c"), row("d")]);
    m.pushContact
      .mockRejectedValueOnce(new m.ResendCallError(422, "Invalid email"))
      .mockResolvedValueOnce({ resendContactId: "rc", unsubscribedInResend: true })
      .mockRejectedValueOnce(new m.ResendCallError(429, "Too many requests"));
    const result = await syncCustomersToResendFlow();
    expect(m.pushContact).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(false);
    expect(result.counts).toMatchObject({ unsubscribedInResend: 1, failed: 2, left: 1, pushed: 0 });
    expect(result.notes).toEqual([
      "a…@x.com: Invalid email",
      "Stopped at c…@x.com: Too many requests",
    ]);
  });

  it("gives the Sync button plain words: the first refused address, and why it stopped", async () => {
    m.pendingForResend.mockResolvedValue([row("a"), row("b"), row("c")]);
    m.pushContact
      .mockRejectedValueOnce(new m.ResendCallError(422, "Resend creating a contact failed: bad"))
      .mockRejectedValueOnce(new m.ResendCallError(422, "Resend creating a contact failed: bad"))
      .mockRejectedValueOnce(new m.ResendCallError(429, "Resend updating a contact failed: slow"));
    const { result, failedIds, page } = await syncResendSliceFlow({ limit: 40 });
    expect(failedIds).toEqual(["a", "b"]);
    expect(page).toEqual({ refused: "a…@x.com", stopped: EMAIL_SERVICE_BUSY });
    // Resend's own words stay in the job's notes, never on the page.
    expect(JSON.stringify(page)).not.toMatch(/Resend|failed/);
    expect(result.notes).toContain("Stopped at c…@x.com: Resend updating a contact failed: slow");
  });

  it("says a failure on our side plainly, and nothing when all went well", async () => {
    m.pendingForResend.mockResolvedValue([row("a"), row("b")]);
    m.runUseCase.mockRejectedValueOnce(new Error("connection reset"));
    const stopped = await syncResendSliceFlow({ limit: 40 });
    expect(stopped.page).toEqual({ refused: null, stopped: SYNC_FAILED });
    expect(stopped.result.notes).toEqual(["Stopped at a…@x.com: connection reset"]);

    m.pendingForResend.mockResolvedValue([row("a")]);
    const fine = await syncResendSliceFlow({ limit: 40 });
    expect(fine.page).toEqual({ refused: null, stopped: null });
  });

  it("lifts Resend's old unsubscribe only for a customer the read says agreed again", async () => {
    m.pendingForResend.mockResolvedValue([
      // Consent given again over a recorded unsubscribe: recordConsent cleared it.
      row("a", { reconsented: true }),
      row("b"),
      // Not subscribed: nothing to lift, whatever the read says.
      row("c", { action: "UNSUBSCRIBE", resendContactId: "rc_c", reconsented: true }),
    ]);
    await syncCustomersToResendFlow();
    expect(m.pushContact.mock.calls.map(([c]) => [c.email, c.reconsented])).toEqual([
      ["a@x.com", true],
      ["b@x.com", false],
    ]);
    // The history hears of it, so the same yes never lifts a later unsubscribe.
    expect(
      m.runUseCase.mock.calls.map(([, input]) => [input.customerId, input.reconsented])
    ).toEqual([
      ["a", true],
      ["b", false],
      ["c", false],
    ]);
  });

  it("skips the contacts refused earlier in the round, and returns this slice's refusals", async () => {
    m.pendingForResend.mockResolvedValue([row("a"), row("b")]);
    m.pushContact.mockRejectedValueOnce(new m.ResendCallError(422, "Invalid email"));
    const { result, failedIds } = await syncResendSliceFlow({ limit: 40, skipIds: ["x", "y"] });
    expect(m.pendingForResend).toHaveBeenCalledWith(
      { name: "db" },
      { limit: 40, testAddressesOnly: false, skipIds: ["x", "y"] }
    );
    expect(failedIds).toEqual(["a"]);
    expect(result.counts).toMatchObject({ failed: 1, pushed: 1 });
  });

  it("counts a customer who changed while being pushed", async () => {
    m.pendingForResend.mockResolvedValue([row("a")]);
    m.runUseCase.mockResolvedValue({ synced: false });
    const result = await syncCustomersToResendFlow();
    expect(result).toMatchObject({ ok: true, counts: { changedMeanwhile: 1, pushed: 0 } });
  });
});

describe("one sync at a time", () => {
  it("does nothing while another is going, and says so on the page", async () => {
    m.claimJobRun.mockResolvedValue({ claimed: false, id: "run-2", runningId: "run-1" });
    const { result, failedIds, page } = await syncResendSliceFlow({ limit: 40 });
    expect(m.pendingForResend).not.toHaveBeenCalled();
    expect(m.finishJobRun).not.toHaveBeenCalled();
    expect({ failedIds, page }).toEqual({
      failedIds: [],
      page: { refused: null, stopped: SYNC_RUNNING },
    });
    expect(result).toEqual({ ok: true, counts: {}, notes: ["Another sync was running."] });

    // The hourly job asks for the same claim, and still follows the campaigns.
    const job = await syncCustomersToResendFlow();
    expect(m.claimJobRun.mock.calls.map(([, claim]) => claim.job)).toEqual([
      "resend-contacts",
      "resend-contacts",
    ]);
    expect(job).toMatchObject({ ok: true, notes: ["Another sync was running."] });
    expect(m.followScheduledCampaignsFlow).toHaveBeenCalledTimes(1);
  });

  it("lets the next one go when it's done, and when it fails", async () => {
    const closed = [{ name: "tx" }, "run-1", expect.objectContaining({ ok: true, error: null })];
    m.pendingForResend.mockResolvedValue([row("a")]);
    await syncResendSliceFlow({ limit: 40 });
    expect(m.finishJobRun.mock.calls).toEqual([closed]);
    m.pendingForResend.mockRejectedValue(new Error("connection reset"));
    await expect(syncResendSliceFlow({ limit: 40 })).rejects.toThrow("connection reset");
    expect(m.finishJobRun.mock.calls).toEqual([closed, closed]);
  });

  it("keeps what the sync did when its claim can't be closed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.pendingForResend.mockResolvedValue([row("a")]);
    m.finishJobRun.mockRejectedValue(new Error("connection reset"));
    const { result } = await syncResendSliceFlow({ limit: 40 });
    expect(result).toMatchObject({ ok: true, counts: { pushed: 1 } });
  });
});

describe("checkUnsubscribesWithResendFlow", () => {
  const robin: StaffActor = { kind: "STAFF", userId: "staff-1", roles: ["marketing"] };
  const contact = (email: string, unsubscribed: boolean) => ({
    id: `rc_${email.split("@")[0]}`,
    email,
    unsubscribed,
  });
  const subscriber = (email: string, resendContactId: string | null = null) => ({
    id: `c_${email.split("@")[0]}`,
    email,
    resendContactId,
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  });

  it("records each unsubscribe Resend has that KOS missed, through the sync's own path", async () => {
    m.listEveryoneContacts
      .mockResolvedValueOnce({
        contacts: [contact("a@example.com", false), contact("B@Example.com", true)],
        next: "rc_b",
      })
      .mockResolvedValueOnce({ contacts: [contact("c@example.com", true)], next: null });
    m.syncedSubscribersByEmail
      .mockResolvedValueOnce([subscriber("b@example.com", "rc_b_kos")])
      .mockResolvedValueOnce([subscriber("c@example.com")]);
    m.runUseCase.mockResolvedValueOnce({ synced: true }).mockResolvedValueOnce({ synced: false });

    expect(await checkUnsubscribesWithResendFlow({ after: null }, robin)).toEqual({
      checked: 3,
      newlyUnsubscribed: 1,
      next: null,
      error: null,
    });
    expect(m.listEveryoneContacts.mock.calls).toEqual([[null], ["rc_b"]]);
    expect(m.syncedSubscribersByEmail).toHaveBeenNthCalledWith(
      1,
      { name: "db" },
      ["b@example.com"],
      false
    );
    expect(m.runUseCase).toHaveBeenNthCalledWith(
      1,
      "recordResendSync",
      {
        customerId: "c_b",
        readUpdatedAt: new Date("2026-12-01T00:00:00.000Z"),
        resendContactId: "rc_b_kos",
        unsubscribedInResend: true,
      },
      robin
    );
    // No Resend id kept yet: the contact's own.
    expect(m.runUseCase.mock.calls[1][1]).toMatchObject({ resendContactId: "rc_c" });
  });

  it("asks nothing of the database when nobody on a page unsubscribed", async () => {
    m.listEveryoneContacts.mockResolvedValueOnce({
      contacts: [contact("a@example.com", false)],
      next: null,
    });
    expect(await checkUnsubscribesWithResendFlow({ after: "rc_x" }, robin)).toEqual({
      checked: 1,
      newlyUnsubscribed: 0,
      next: null,
      error: null,
    });
    expect(m.listEveryoneContacts).toHaveBeenCalledWith("rc_x");
    expect(m.syncedSubscribersByEmail).not.toHaveBeenCalled();
  });

  it("outside production looks only at test addresses", async () => {
    m.production = false;
    m.listEveryoneContacts.mockResolvedValueOnce({
      contacts: [contact("real@example.com", true), contact("bounced@resend.dev", true)],
      next: null,
    });
    m.syncedSubscribersByEmail.mockResolvedValueOnce([]);
    expect(await checkUnsubscribesWithResendFlow({ after: null }, robin)).toMatchObject({
      checked: 1,
      newlyUnsubscribed: 0,
    });
    expect(m.syncedSubscribersByEmail).toHaveBeenCalledWith(
      { name: "db" },
      ["bounced@resend.dev"],
      true
    );
  });

  it("stops at a rate limit and hands back the page to read again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.listEveryoneContacts
      .mockResolvedValueOnce({ contacts: [contact("a@example.com", false)], next: "rc_a" })
      .mockRejectedValueOnce(new m.ResendCallError(429, "Too many requests"));
    const result = await checkUnsubscribesWithResendFlow({ after: null }, robin);
    expect(result).toMatchObject({ checked: 1, newlyUnsubscribed: 0, next: "rc_a" });
    expect(result.error).toBe("The email service is busy. Wait a minute before you retry.");
  });

  it("says a refusal in plain words, keeping Resend's own message for the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.listEveryoneContacts.mockRejectedValueOnce(new m.ResendCallError(401, "API key is invalid"));
    const result = await checkUnsubscribesWithResendFlow({ after: "rc_x" }, robin);
    expect(result).toEqual({
      checked: 0,
      newlyUnsubscribed: 0,
      next: "rc_x",
      error: "The email service rejected the request. Try again later.",
    });
    expect(log).toHaveBeenCalledWith(expect.any(String), "API key is invalid");
  });

  it("hands back where it got to when its time is up", async () => {
    const clock = vi.spyOn(Date, "now");
    clock.mockReturnValueOnce(0).mockReturnValue(60_000);
    m.listEveryoneContacts.mockResolvedValue({
      contacts: [contact("a@example.com", false)],
      next: "rc_a",
    });
    expect(await checkUnsubscribesWithResendFlow({ after: null }, robin)).toEqual({
      checked: 1,
      newlyUnsubscribed: 0,
      next: "rc_a",
      error: null,
    });
    expect(m.listEveryoneContacts).toHaveBeenCalledTimes(1);
    clock.mockRestore();
  });

  it("needs marketing:send", async () => {
    const broker: StaffActor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
    await expect(checkUnsubscribesWithResendFlow({ after: null }, broker)).rejects.toMatchObject({
      status: 403,
    });
    expect(m.listEveryoneContacts).not.toHaveBeenCalled();
  });
});
