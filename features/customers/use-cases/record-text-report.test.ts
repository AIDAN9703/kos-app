import { beforeEach, describe, expect, it, vi } from "vitest";
import { systemActor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({ recordTextStatus: vi.fn(), recordSmsKeyword: vi.fn() }));
vi.mock("@/features/messaging/queries/messages.writes", () => ({
  recordTextStatus: m.recordTextStatus,
}));
vi.mock("./record-sms-keyword", () => ({ recordSmsKeyword: m.recordSmsKeyword }));

const { recordTextReport } = await import("./record-text-report");

const now = new Date("2026-12-24T15:00:00Z");
const ctx = {
  tx: {},
  actor: systemActor("twilio-inbound"),
  now,
  after: () => {},
} as unknown as Ctx;
const toAddress = "+13055550100";
const messageId = "m1";

beforeEach(() => {
  vi.clearAllMocks();
  m.recordTextStatus.mockResolvedValue({ toAddress });
});

describe("recordTextReport", () => {
  it("keeps the report on the text's row, at the time it came", async () => {
    await recordTextReport(ctx, { messageId, report: { outcome: "DELIVERED" } });
    await recordTextReport(ctx, { messageId, report: { outcome: "FAILED", error: "Blocked" } });
    expect(m.recordTextStatus.mock.calls).toEqual([
      [ctx.tx, messageId, { outcome: "DELIVERED", at: now }],
      [ctx.tx, messageId, { outcome: "FAILED", error: "Blocked", at: now }],
    ]);
    expect(m.recordSmsKeyword).not.toHaveBeenCalled();
  });

  it("records the STOP behind a refusal, only when the text is one of ours", async () => {
    await recordTextReport(ctx, { messageId, report: { outcome: "OPTED_OUT" } });
    expect(m.recordSmsKeyword).toHaveBeenCalledExactlyOnceWith(ctx, {
      phone: toAddress,
      keyword: "STOP",
    });
    m.recordSmsKeyword.mockClear();
    m.recordTextStatus.mockResolvedValue(null);
    await recordTextReport(ctx, { messageId, report: { outcome: "OPTED_OUT" } });
    expect(m.recordSmsKeyword).not.toHaveBeenCalled();
  });
});
