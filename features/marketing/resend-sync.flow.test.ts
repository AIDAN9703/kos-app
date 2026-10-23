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
    pushContact: vi.fn(),
    runUseCase: vi.fn(),
    production: true,
  };
});

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("./queries/contacts.reads", () => ({ pendingForResend: m.pendingForResend }));
vi.mock("./resend-marketing.service", () => ({
  pushContact: m.pushContact,
  ResendCallError: m.ResendCallError,
}));
vi.mock("./use-cases", () => ({ recordResendSync: "recordResendSync" }));
vi.mock("./marketing.config", () => ({ marketingIsProduction: () => m.production }));

import { syncCustomersToResendFlow, syncResendSliceFlow } from "./resend-sync.flow";

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  email: `${id}@x.com`,
  name: "Ana",
  source: "booking",
  marketingConsentAt: new Date("2026-10-01"),
  marketingUnsubscribedAt: null,
  resendContactId: null,
  reconsented: false,
  updatedAt: new Date("2026-10-02"),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.production = true;
  m.pushContact.mockResolvedValue({ resendContactId: "rc", unsubscribedInResend: false });
  m.runUseCase.mockResolvedValue({ synced: true });
});

describe("syncCustomersToResendFlow", () => {
  it("pushes each waiting customer and records it, oldest change first", async () => {
    m.pendingForResend.mockResolvedValue([
      row("a"),
      row("b", { marketingUnsubscribedAt: new Date("2026-10-05"), resendContactId: "rc_b" }),
    ]);
    const result = await syncCustomersToResendFlow(10);
    expect(m.pendingForResend).toHaveBeenCalledWith(
      { name: "db" },
      { limit: 10, testAddressesOnly: false }
    );
    expect(
      m.pushContact.mock.calls.map(([c]) => [c.email, c.subscribed, c.resendContactId])
    ).toEqual([
      ["a@x.com", true, null],
      ["b@x.com", false, "rc_b"],
    ]);
    expect(m.runUseCase).toHaveBeenCalledWith(
      "recordResendSync",
      {
        customerId: "a",
        readUpdatedAt: new Date("2026-10-02"),
        resendContactId: "rc",
        unsubscribedInResend: false,
      },
      { kind: "SYSTEM", reason: "resend-sync" }
    );
    expect(result).toEqual({
      ok: true,
      counts: {
        waiting: 2,
        pushed: 2,
        unsubscribedInResend: 0,
        changedMeanwhile: 0,
        failed: 0,
        left: 0,
      },
    });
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

  it("lifts Resend's old unsubscribe only for a customer the read says agreed again", async () => {
    m.pendingForResend.mockResolvedValue([
      // Consent given again over a recorded unsubscribe: recordConsent cleared it.
      row("a", { reconsented: true }),
      row("b"),
      // Not subscribed: nothing to lift, whatever the read says.
      row("c", {
        marketingUnsubscribedAt: new Date("2026-10-05"),
        resendContactId: "rc_c",
        reconsented: true,
      }),
    ]);
    await syncCustomersToResendFlow();
    expect(m.pushContact.mock.calls.map(([c]) => [c.email, c.reconsented])).toEqual([
      ["a@x.com", true],
      ["b@x.com", false],
      ["c@x.com", false],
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
