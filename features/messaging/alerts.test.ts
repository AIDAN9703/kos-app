import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  teamRecipients: vi.fn(),
  sendMessage: vi.fn(),
  brokerOnlyAddresses: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));
vi.mock("./recipients", () => ({ teamRecipients: mocks.teamRecipients }));
vi.mock("./queries/messages.reads", () => ({ brokerOnlyAddresses: mocks.brokerOnlyAddresses }));
vi.mock("./send", () => ({ sendMessage: mocks.sendMessage }));

const { alertNeeds, alertTeam, brokerLink } = await import("./alerts");

const alert = {
  kind: "not_confirmed",
  subject: "Not confirmed: KOS-1042",
  heading: "KOS-1042 starts in 30 hours",
  lines: [{ label: "Trip", value: "KOS-1042" }],
  tripId: "trip-1",
  dedupeKey: "team:not_confirmed:trip-1:2026-11-07T14:00:00.000Z",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.brokerOnlyAddresses.mockResolvedValue(new Set());
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("alertTeam", () => {
  it("sends one message per recipient, each keyed :to:<address>, linking the trip's admin page", async () => {
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.sendMessage.mockResolvedValue("sent");
    await expect(alertTeam(alert)).resolves.toEqual(["sent", "sent"]);

    expect(mocks.teamRecipients).toHaveBeenCalledWith(
      { name: "db" },
      { tripId: "trip-1", inquiryId: undefined },
      { brokers: false, except: null }
    );
    expect(mocks.sendMessage).toHaveBeenCalledTimes(2);
    expect(mocks.sendMessage.mock.calls.map(([m]) => m.dedupeKey)).toEqual([
      `${alert.dedupeKey}:to:broker@kos.test`,
      `${alert.dedupeKey}:to:ops@kos.test`,
    ]);
    expect(mocks.sendMessage.mock.calls[0][0]).toMatchObject({
      channel: "EMAIL",
      template: "team.alert",
      audience: "team",
      to: { address: "broker@kos.test" },
      links: { tripId: "trip-1" },
      data: { ...alert, link: "https://kos.test/admin/trips/trip-1" },
    });
  });

  it("reaches a broker only about a job they can do (BUSINESS-RULES 13.4)", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    const team = [
      "owner_no_answer",
      "owner_call",
      "payment_received",
      "refund_failed",
      "payout_overpaid",
      "dispute",
      "broker_trip",
    ];
    const theirs = ["new_inquiry", "reply_due", "request_to_book", "overdue"];
    for (const kind of [...team, ...theirs]) await alertTeam({ ...alert, kind });
    // teamRecipients leaves out a staff owner who is only a broker unless `brokers`.
    expect(mocks.teamRecipients.mock.calls.map(([, , o]) => o.brokers)).toEqual([
      ...team.map(() => false),
      ...theirs.map(() => true),
    ]);
  });

  it("tells an owner's payouts and net rates only to a staff owner whose role sees them", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    const payouts = [
      "payout_reverse",
      "payout_overpaid",
      "payout_split",
      "payout_reclaim",
      "payout_release_gap",
      "payout_details_changed",
      "bank_payout_failed",
      "owner_payouts",
    ];
    for (const kind of payouts) {
      await alertTeam({ ...alert, kind });
      expect(mocks.teamRecipients.mock.lastCall?.[2], kind).toEqual({
        brokers: false,
        except: null,
        needs: { payout: ["view"] },
      });
      expect(alertNeeds(kind), kind).toEqual({ payout: ["view"] });
    }
    await alertTeam({ ...alert, kind: "owner_rates_changed" });
    expect(mocks.teamRecipients.mock.lastCall?.[2].needs).toEqual({ trip: ["view-economics"] });
    // The day's work goes to whoever the trip is assigned to, Operations included.
    for (const kind of ["not_confirmed", "payment_received", "owner_no_answer", "constructor"]) {
      await alertTeam({ ...alert, kind });
      expect(mocks.teamRecipients.mock.lastCall?.[2], kind).not.toHaveProperty("needs");
      expect(alertNeeds(kind), kind).toBeNull();
    }
  });

  it("never alerts whoever made the trip or lead, and keeps who that was out of the email", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    mocks.sendMessage.mockResolvedValue("sent");
    await alertTeam({ ...alert, kind: "new_inquiry", madeBy: "broker-1" });
    expect(mocks.teamRecipients.mock.calls[0][2]).toEqual({ brokers: true, except: "broker-1" });
    expect(mocks.sendMessage.mock.calls[0][0].data).not.toHaveProperty("madeBy");
  });

  it("makes a path absolute and keeps a full link", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    await alertTeam({ ...alert, link: "/admin/directory/owners/o-1" });
    expect(mocks.sendMessage.mock.calls[0][0].data.link).toBe(
      "https://kos.test/admin/directory/owners/o-1"
    );
    await alertTeam({ ...alert, link: "https://dashboard.stripe.com/x" });
    expect(mocks.sendMessage.mock.calls[1][0].data.link).toBe("https://dashboard.stripe.com/x");
    await alertTeam({ ...alert, tripId: undefined, inquiryId: "inq-1" });
    expect(mocks.sendMessage.mock.calls[2][0].data.link).toBe(
      "https://kos.test/admin/trips/leads/inq-1"
    );
  });

  it("links a broker who isn't an admin to the broker portal's trip or lead", async () => {
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.brokerOnlyAddresses.mockResolvedValue(new Set(["broker@kos.test"]));
    await alertTeam(alert);
    expect(mocks.brokerOnlyAddresses).toHaveBeenCalledWith({ name: "db" }, [
      "broker@kos.test",
      "ops@kos.test",
    ]);
    expect(mocks.sendMessage.mock.calls.map(([m]) => m.data.link)).toEqual([
      "https://kos.test/brokers/trips/trip-1",
      "https://kos.test/admin/trips/trip-1",
    ]);
    await alertTeam({ ...alert, tripId: undefined, inquiryId: "inq-1" });
    expect(mocks.sendMessage.mock.calls[2][0].data.link).toBe(
      "https://kos.test/brokers/trips/leads/inq-1"
    );
    expect(mocks.sendMessage.mock.calls[3][0].data.link).toBe(
      "https://kos.test/admin/trips/leads/inq-1"
    );
    await alertTeam({ ...alert, link: "https://kos.test/admin/boats/b-1" });
    expect(mocks.sendMessage.mock.calls[4][0].data.link).toBe("https://kos.test/admin/boats/b-1");
    // An old lead link opens the broker's lead; the old Log a lead, their New trip or lead door.
    await alertTeam({ ...alert, link: "/admin/inquiries/inq-2" });
    expect(mocks.sendMessage.mock.calls[6][0].data.link).toBe(
      "https://kos.test/brokers/trips/leads/inq-2"
    );
    await alertTeam({ ...alert, link: "/admin/trips/leads?log=true" });
    expect(mocks.sendMessage.mock.calls[8][0].data.link).toBe("https://kos.test/brokers/trips/new");
    expect(mocks.sendMessage.mock.calls[9][0].data.link).toBe(
      "https://kos.test/admin/trips/leads?log=true"
    );
  });

  it("maps each team path to the broker portal's (PORTALS 5.2)", () => {
    const cases: [string, string][] = [
      ["https://kos.test/admin/trips/leads/inq-3", "https://kos.test/brokers/trips/leads/inq-3"],
      [
        "https://kos.test/admin/trips/leads/inq-3?reply=1",
        "https://kos.test/brokers/trips/leads/inq-3?reply=1",
      ],
      ["https://kos.test/admin/inquiries/inq-4/", "https://kos.test/brokers/trips/leads/inq-4"],
      // The old leads list is the New lane, its search and filters kept.
      ["https://kos.test/admin/trips/leads", "https://kos.test/brokers?lane=new"],
      [
        "https://kos.test/admin/inquiries?view=CLOSED&search=lopez",
        "https://kos.test/brokers?lane=closed&search=lopez",
      ],
      ["https://kos.test/admin/trips?waiting=owner", "https://kos.test/brokers?waiting=owner"],
      ["https://kos.test/admin/trips", "https://kos.test/brokers"],
      // An alert with no trip or lead links to /admin: the broker's home, not /403.
      ["https://kos.test/admin", "https://kos.test/brokers"],
      ["https://kos.test/admin/?x=1#top", "https://kos.test/brokers?x=1#top"],
      [
        "https://kos.test/admin/trips/new?leadId=inq-5",
        "https://kos.test/brokers/trips/new?leadId=inq-5",
      ],
      ["https://kos.test/admin/trips/trip-9#money", "https://kos.test/brokers/trips/trip-9#money"],
      // Not a trip or a lead, or not ours: kept.
      ["https://kos.test/admin/money?tab=collect", "https://kos.test/admin/money?tab=collect"],
      ["https://kos.test/admin/tripsheet", "https://kos.test/admin/tripsheet"],
      ["https://other.test/admin/trips/trip-9", "https://other.test/admin/trips/trip-9"],
    ];
    for (const [from, to] of cases) expect(brokerLink(from), from).toBe(to);
  });

  it("sends every time without a dedupe key", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    await alertTeam({ ...alert, dedupeKey: undefined });
    await alertTeam({ ...alert, dedupeKey: undefined });
    const [a, b] = mocks.sendMessage.mock.calls.map(([m]) => m.dedupeKey);
    expect(a).toMatch(/^team:not_confirmed:[0-9a-f-]{36}:to:ops@kos\.test$/);
    expect(a).not.toBe(b);
  });

  it("returns what each recipient's send did, so a repeat run reads as duplicates", async () => {
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.sendMessage.mockResolvedValueOnce("redirected").mockResolvedValueOnce("duplicate");
    await expect(alertTeam(alert)).resolves.toEqual(["redirected", "duplicate"]);
    mocks.sendMessage.mockResolvedValue("duplicate");
    await expect(alertTeam(alert)).resolves.toEqual(["duplicate", "duplicate"]);
  });

  it("stores and sends no amount, whoever gets it, and says where the figures are", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    mocks.sendMessage.mockResolvedValue("sent");
    await alertTeam({
      ...alert,
      heading: "Owner overpaid by $250.00",
      lines: [...alert.lines, { label: "Paid above the new pay", value: "$250.00" }],
    });
    const { data } = mocks.sendMessage.mock.calls[0][0];
    expect(JSON.stringify(data)).not.toContain("$");
    expect(data).toMatchObject({
      heading: "Owner overpaid by an amount",
      lines: alert.lines,
      figures: "trip",
    });
  });

  it("sends nothing, and returns no outcomes, when there's nobody to alert", async () => {
    mocks.teamRecipients.mockResolvedValue([]);
    await expect(alertTeam(alert)).resolves.toEqual([]);
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("never throws: a failure on the way is a failed outcome", async () => {
    mocks.teamRecipients.mockRejectedValue(new Error("db down"));
    await expect(alertTeam(alert)).resolves.toEqual(["failed"]);
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.sendMessage.mockResolvedValueOnce("sent").mockRejectedValueOnce(new Error("boom"));
    await expect(alertTeam(alert)).resolves.toEqual(["sent", "failed"]);
  });
});
