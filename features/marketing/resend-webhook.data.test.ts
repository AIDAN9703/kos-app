import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ runUseCase: vi.fn() }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("./use-cases", () => ({ recordResendUnsubscribes: "recordResendUnsubscribes" }));

import { AccessDenied } from "@/shared/lib/errors";
import { receiveResendWebhook, signedByResend, unsubscribesIn } from "./resend-webhook.data";

const KEY = Buffer.from("a test signing key, 32 bytes long");
const SECRET = `whsec_${KEY.toString("base64")}`;
const NOW = 1_790_000_000;

function sign(id: string, timestamp: number, payload: string, key = KEY): string {
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${payload}`).digest("base64")}`;
}

describe("signedByResend", () => {
  const body = JSON.stringify({
    type: "contact.updated",
    data: { email: "a@x.com", unsubscribed: true },
  });

  it("accepts Resend's signature, among others in the header", () => {
    const headers = {
      id: "msg_1",
      timestamp: String(NOW),
      signature: `v1,bm9wZQ== ${sign("msg_1", NOW, body)}`,
    };
    expect(signedByResend(body, headers, SECRET, NOW)).toBe(true);
    // A secret given without its prefix works too.
    expect(signedByResend(body, headers, KEY.toString("base64"), NOW)).toBe(true);
  });

  it("refuses a changed body, another key, missing headers, other versions and stale timestamps", () => {
    const signature = sign("msg_1", NOW, body);
    const headers = { id: "msg_1", timestamp: String(NOW), signature };
    expect(signedByResend(`${body} `, headers, SECRET, NOW)).toBe(false);
    expect(
      signedByResend(
        body,
        { ...headers, signature: sign("msg_1", NOW, body, Buffer.from("other")) },
        SECRET,
        NOW
      )
    ).toBe(false);
    expect(signedByResend(body, { ...headers, id: "" }, SECRET, NOW)).toBe(false);
    expect(
      signedByResend(body, { ...headers, signature: signature.replace("v1,", "v2,") }, SECRET, NOW)
    ).toBe(false);
    expect(signedByResend(body, headers, SECRET, NOW + 301)).toBe(false);
    expect(signedByResend(body, headers, SECRET, NOW - 301)).toBe(false);
    expect(signedByResend(body, { ...headers, timestamp: "12abc" }, SECRET, NOW)).toBe(false);
  });
});

describe("unsubscribesIn", () => {
  it("reads unsubscribes, deletions and complaints, by Resend's clock", () => {
    expect(
      unsubscribesIn({
        type: "contact.updated",
        created_at: "2026-10-22T10:00:00.000Z",
        data: { email: "a@x.com", unsubscribed: true },
      })
    ).toEqual({ emails: ["a@x.com"], at: new Date("2026-10-22T10:00:00.000Z") });
    expect(unsubscribesIn({ type: "contact.deleted", data: { email: "b@x.com" } })?.emails).toEqual(
      ["b@x.com"]
    );
    expect(
      unsubscribesIn({ type: "email.complained", data: { to: ["c@x.com", "d@x.com"] } })?.emails
    ).toEqual(["c@x.com", "d@x.com"]);
  });

  it("ignores a resubscribe and every other event", () => {
    expect(
      unsubscribesIn({ type: "contact.updated", data: { email: "a@x.com", unsubscribed: false } })
    ).toBeNull();
    expect(unsubscribesIn({ type: "email.delivered", data: { to: ["a@x.com"] } })).toBeNull();
    expect(unsubscribesIn("nonsense")).toBeNull();
  });
});

describe("receiveResendWebhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("RESEND_WEBHOOK_SECRET", SECRET);
  });
  afterEach(() => vi.unstubAllEnvs());

  const deliver = (event: unknown, signature?: string) => {
    const payload = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    return receiveResendWebhook(payload, {
      id: "msg_9",
      timestamp: String(timestamp),
      signature: signature ?? sign("msg_9", timestamp, payload),
    });
  };

  it("records an unsubscribe as the system", async () => {
    await deliver({ type: "contact.updated", data: { email: "a@x.com", unsubscribed: true } });
    expect(m.runUseCase).toHaveBeenCalledWith(
      "recordResendUnsubscribes",
      expect.objectContaining({ emails: ["a@x.com"] }),
      { kind: "SYSTEM", reason: "resend-webhook" }
    );
  });

  it("acknowledges other events without recording", async () => {
    await deliver({ type: "email.opened", data: { to: ["a@x.com"] } });
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("refuses a bad signature (401) and fails without a secret (500, so Resend retries)", async () => {
    await expect(
      deliver({ type: "contact.deleted", data: { email: "a@x.com" } }, "v1,bad")
    ).rejects.toBeInstanceOf(AccessDenied);
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
    await expect(deliver({ type: "contact.deleted", data: { email: "a@x.com" } })).rejects.toThrow(
      /not configured/
    );
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});
