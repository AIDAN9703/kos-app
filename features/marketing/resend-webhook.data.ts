import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { recordResendUnsubscribes } from "./use-cases";

/**
 * app/api/webhook/resend: Resend's marketing events (rule 14.2). No session:
 * Resend signs each delivery (Standard Webhooks, as Svix does), checked here
 * with node:crypto against RESEND_WEBHOOK_SECRET.
 *
 * An unsubscribe in Resend becomes one here (recordMarketingUnsubscribe):
 * - contact.updated with unsubscribed: true (their click, or the team in Resend)
 * - contact.deleted (taken off in Resend's dashboard)
 * - email.complained (marked as spam), for each address it went to
 * Anything else is acknowledged and ignored; nothing here ever subscribes
 * anyone. A redelivery changes nothing the first delivery didn't.
 */

const ACTOR = systemActor("resend-webhook");

/** Standard Webhooks' tolerance: a delivery signed more than 5 minutes away from now is refused. */
const TOLERANCE_SECONDS = 5 * 60;
const SECRET_PREFIX = "whsec_";

export interface ResendWebhookHeaders {
  id: string;
  timestamp: string;
  signature: string;
}

/**
 * The delivery is Resend's: an HMAC-SHA256 of "<id>.<timestamp>.<body>",
 * keyed with the secret's base64 bytes, matches one of the "v1,<base64>"
 * signatures in the header, and the timestamp is within 5 minutes of now.
 */
export function signedByResend(
  payload: string,
  headers: ResendWebhookHeaders,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): boolean {
  if (!headers.id || !headers.timestamp || !headers.signature) return false;
  if (!/^\d+$/.test(headers.timestamp)) return false;
  const timestamp = Number(headers.timestamp);
  if (Math.abs(nowSeconds - timestamp) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(
    secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret,
    "base64"
  );
  const expected = Buffer.from(
    createHmac("sha256", key)
      .update(`${headers.id}.${timestamp}.${payload}`, "utf8")
      .digest("base64"),
    "utf8"
  );
  return headers.signature.split(" ").some((entry) => {
    const [version, signature] = entry.split(",");
    if (version !== "v1" || !signature) return false;
    const given = Buffer.from(signature, "utf8");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const contactEvent = z.object({
  type: z.enum(["contact.updated", "contact.deleted"]),
  created_at: z.string().optional(),
  data: z.object({ email: z.string(), unsubscribed: z.boolean().optional() }),
});
const complaintEvent = z.object({
  type: z.literal("email.complained"),
  created_at: z.string().optional(),
  data: z.object({ to: z.union([z.array(z.string()), z.string()]) }),
});

/** When it happened, by Resend's clock; now when that's missing or unreadable. */
function eventTime(createdAt: string | undefined): Date {
  const at = createdAt ? new Date(createdAt) : null;
  return at && !Number.isNaN(at.getTime()) ? at : new Date();
}

/** The addresses an event unsubscribes, and when; null for an event that changes nothing. */
export function unsubscribesIn(event: unknown): { emails: string[]; at: Date } | null {
  const contact = contactEvent.safeParse(event);
  if (contact.success) {
    const { type, data, created_at } = contact.data;
    if (type === "contact.updated" && data.unsubscribed !== true) return null;
    return { emails: [data.email], at: eventTime(created_at) };
  }
  const complaint = complaintEvent.safeParse(event);
  if (complaint.success) {
    const to = complaint.data.data.to;
    return { emails: Array.isArray(to) ? to : [to], at: eventTime(complaint.data.created_at) };
  }
  return null;
}

/**
 * Receives one Resend delivery. A missing secret is a 500, so Resend retries
 * once it's set; a bad signature is a 401, before the body is read. A failed
 * record throws (500) and Resend retries it.
 */
export async function receiveResendWebhook(
  payload: string,
  headers: ResendWebhookHeaders
): Promise<void> {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) throw new Error("RESEND_WEBHOOK_SECRET is not configured");
  if (!signedByResend(payload, headers, secret))
    throw new AccessDenied("Invalid webhook signature", 401);

  let event: unknown;
  try {
    event = JSON.parse(payload);
  } catch {
    return; // Signed, but not JSON: nothing we can act on.
  }
  const unsubscribes = unsubscribesIn(event);
  if (!unsubscribes || unsubscribes.emails.length === 0) return;
  await runUseCase(recordResendUnsubscribes, unsubscribes, ACTOR);
}
