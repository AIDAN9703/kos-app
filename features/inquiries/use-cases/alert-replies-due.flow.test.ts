import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_POLICY } from "@/shared/domain/policy";

const m = vi.hoisted(() => ({
  listInquiriesAwaitingReply: vi.fn(),
  tripsNeedingWork: vi.fn(),
  getTrip: vi.fn(),
  getCustomer: vi.fn(),
  alertTeam: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { fake: "db" } }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => DEFAULT_POLICY,
}));
vi.mock("../queries/inquiries.reads", () => ({
  listInquiriesAwaitingReply: m.listInquiriesAwaitingReply,
}));
vi.mock("@/features/trips/queries/trips.reads", () => ({
  getTrip: m.getTrip,
  tripsNeedingWork: m.tripsNeedingWork,
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({ getCustomer: m.getCustomer }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));

const { alertRepliesDueFlow } = await import("./alert-replies-due.flow");

const now = new Date("2026-10-26T13:00:00Z");
const inquiry = {
  id: "inq-1",
  customerName: "Maria Lopez",
  channel: "WEBSITE",
  staffName: null,
  createdAt: new Date("2026-10-25T16:00:00Z"),
  replyDueAt: new Date("2026-10-26T16:00:00Z"),
};

beforeEach(() => {
  vi.resetAllMocks();
  m.listInquiriesAwaitingReply.mockResolvedValue([inquiry]);
  m.tripsNeedingWork.mockResolvedValue([{ tripId: "t1", dueKey: "team:reply_due:t1" }]);
  m.getTrip.mockResolvedValue({
    id: "t1",
    number: 1005,
    customerId: "cust-1",
    createdAt: new Date("2026-10-25T15:00:00Z"),
  });
  m.getCustomer.mockResolvedValue({ name: "Ana Diaz" });
});

describe("alertRepliesDueFlow", () => {
  it("alerts each inquiry and request once per key", async () => {
    m.alertTeam.mockResolvedValue(["sent"]);
    const result = await alertRepliesDueFlow(now);
    expect(m.alertTeam.mock.calls.map(([a]) => a.dedupeKey)).toEqual([
      "team:reply_due:inq-1",
      "team:reply_due:t1",
    ]);
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, inquiries: 1, requests: 1, noTeamRecipient: 0, sent: 2 },
    });
  });

  it("counts what each send did: a repeat run within the window is all duplicates", async () => {
    m.alertTeam.mockResolvedValue(["duplicate", "duplicate"]);
    const result = await alertRepliesDueFlow(now);
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, inquiries: 1, requests: 1, noTeamRecipient: 0, duplicate: 4 },
    });
  });

  it("counts nobody to alert, and is not ok when an alert failed", async () => {
    m.alertTeam.mockResolvedValueOnce([]).mockResolvedValueOnce(["failed"]);
    const result = await alertRepliesDueFlow(now);
    expect(result.ok).toBe(false);
    expect(result.counts).toEqual({
      errors: 0,
      inquiries: 1,
      requests: 1,
      noTeamRecipient: 1,
      failed: 1,
    });
  });

  it("notes a request that vanished before it was alerted", async () => {
    m.listInquiriesAwaitingReply.mockResolvedValue([]);
    m.getTrip.mockResolvedValue(null);
    const result = await alertRepliesDueFlow(now);
    expect(m.alertTeam).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, inquiries: 0, requests: 0, noTeamRecipient: 0 },
      notes: ["1 request(s) vanished before alerting"],
    });
  });
});
