import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({
  logEvent: vi.fn(),
  alertTeam: vi.fn(),
  sendMessage: vi.fn(),
  getPayoutAccount: vi.fn(),
  ownerPayRecipients: vi.fn(),
  getUserName: vi.fn(),
}));
vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage }));
vi.mock("@/features/trips/queries/trips.reads", () => ({ getUserName: m.getUserName }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));
vi.mock("../queries/payouts.reads", () => ({
  getPayoutAccount: m.getPayoutAccount,
  ownerPayRecipients: m.ownerPayRecipients,
}));

const { recordPayoutDetailsChange } = await import("./payout-details-changed");

const NOW = new Date("2026-10-30T22:05:00Z");
const ACCOUNT = "acct-1";
const owner: Actor = { kind: "OWNER", userId: "user-1", ownerAccountId: ACCOUNT, role: "OWNER" };
const staff: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };

/** A ctx that queues its after-commit effects, to run them as runUseCase would. */
function ctxFor(actor: Actor) {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx: Ctx = {
    tx: { name: "tx" } as unknown as Tx,
    actor,
    now: NOW,
    after: (e) => void effects.push(e),
  };
  return { ctx, commit: () => Promise.all(effects.map((e) => e())) };
}

const before = { zelleContact: "sam@example.com", payoutMethod: "ZELLE" as const };
const after = { zelleContact: "thief@example.com", payoutMethod: "ZELLE" as const };

beforeEach(() => {
  vi.resetAllMocks();
  m.logEvent.mockResolvedValue("event-1");
  m.alertTeam.mockResolvedValue([]);
  m.sendMessage.mockResolvedValue("sent");
  m.getPayoutAccount.mockResolvedValue({ id: ACCOUNT, name: "Bayview Yachts" });
  // The account's Owners (ownerPayRecipients leaves Managers out).
  m.ownerPayRecipients.mockResolvedValue([
    { email: "sam@bayview.test", name: "Sam" },
    { email: "rae@bayview.test", name: "Rae" },
  ]);
  m.getUserName.mockResolvedValue("Sam Rivera");
});

describe("recordPayoutDetailsChange", () => {
  it("logs the change on the owner with the details before and after", async () => {
    const { ctx } = ctxFor(owner);
    expect(await recordPayoutDetailsChange(ctx, { ownerAccountId: ACCOUNT, before, after })).toBe(
      true
    );
    // logEvent fills the actor (the owner who saved it) from ctx.
    expect(m.logEvent).toHaveBeenCalledWith(ctx, {
      ownerAccountId: ACCOUNT,
      type: "owner_account.payout_details_changed",
      summary: "Zelle contact changed from sam@example.com to thief@example.com",
      before,
      after,
    });
  });

  it("alerts the team after commit when an Owner made the change", async () => {
    const { ctx, commit } = ctxFor(owner);
    await recordPayoutDetailsChange(ctx, { ownerAccountId: ACCOUNT, before, after });
    expect(m.alertTeam).not.toHaveBeenCalled();
    await commit();
    expect(m.getUserName).toHaveBeenCalledWith(expect.anything(), "user-1");
    expect(m.alertTeam).toHaveBeenCalledWith({
      kind: "payout_details_changed",
      subject: "Bayview Yachts changed their payout details",
      heading: "Bayview Yachts changed their payout details",
      lines: [
        { label: "Owner", value: "Bayview Yachts" },
        { label: "Zelle contact", value: "sam@example.com → thief@example.com" },
        { label: "When", value: "Fri, Oct 30 at 6:05 PM EDT" },
        { label: "By", value: "Sam Rivera" },
      ],
      note: "Saved in the owner portal. Nothing is paid to it until a super admin approves it on the owner's page: call the owner on a number you already have first.",
      link: `/admin/directory/owners/${ACCOUNT}`,
      dedupeKey: "team:payout_details_changed:event-1",
    });
  });

  it("emails each Owner of the account once per change, after commit", async () => {
    const log = vi.spyOn(console, "error");
    const { ctx, commit } = ctxFor(owner);
    await recordPayoutDetailsChange(ctx, { ownerAccountId: ACCOUNT, before, after });
    expect(m.sendMessage).not.toHaveBeenCalled();
    await commit();
    expect(m.ownerPayRecipients).toHaveBeenCalledWith(expect.anything(), ACCOUNT);
    expect(m.sendMessage).toHaveBeenCalledTimes(2);
    expect(m.sendMessage).toHaveBeenNthCalledWith(1, {
      dedupeKey: "owner_payout_details:event-1:to:sam@bayview.test",
      channel: "EMAIL",
      template: "owner.payout_details_changed",
      data: {
        ownerName: "Sam",
        accountName: "Bayview Yachts",
        changes: [{ label: "Zelle contact", was: "sam@example.com", now: "thief@example.com" }],
        when: "Fri, Oct 30 at 6:05 PM EDT",
        changedBy: "Sam Rivera",
        earningsUrl: "https://kos.test/owner/earnings",
      },
      to: { address: "sam@bayview.test", name: "Sam" },
      audience: "owner",
      links: { ownerAccountId: ACCOUNT },
    });
    expect(m.sendMessage.mock.calls[1][0].dedupeKey).toBe(
      "owner_payout_details:event-1:to:rae@bayview.test"
    );
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("only logs a staff edit", async () => {
    const { ctx, commit } = ctxFor(staff);
    expect(await recordPayoutDetailsChange(ctx, { ownerAccountId: ACCOUNT, before, after })).toBe(
      true
    );
    await commit();
    expect(m.logEvent).toHaveBeenCalledOnce();
    expect(m.alertTeam).not.toHaveBeenCalled();
    expect(m.ownerPayRecipients).not.toHaveBeenCalled();
    expect(m.sendMessage).not.toHaveBeenCalled();
  });

  it("does nothing when nothing changed", async () => {
    const { ctx, commit } = ctxFor(owner);
    expect(
      await recordPayoutDetailsChange(ctx, { ownerAccountId: ACCOUNT, before, after: before })
    ).toBe(false);
    await commit();
    expect(m.logEvent).not.toHaveBeenCalled();
    expect(m.alertTeam).not.toHaveBeenCalled();
  });

  it("never throws after commit when a read fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.getPayoutAccount.mockRejectedValue(new Error("down"));
    const { ctx, commit } = ctxFor(owner);
    await recordPayoutDetailsChange(ctx, { ownerAccountId: ACCOUNT, before, after });
    await expect(commit()).resolves.toBeDefined();
    expect(m.alertTeam).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
