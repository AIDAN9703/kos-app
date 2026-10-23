import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { fetchReceivedEmailFlow, ingestMarketplaceEmailFlow, storeInboundEmail } from "./use-cases";

/**
 * app/api/inbound-email: marketplace notification emails (Boatsetter,
 * GetMyBoat) that Resend receives at the leads address and forwards here
 * (rule 5.1). Replaces features/bookings/inbound-email.data.ts. No session:
 * Resend proves itself with its svix signature.
 */

const ACTOR = systemActor("inbound-email");
/** Notification emails are a few kilobytes. */
const MAX_BODY_BYTES = 1_000_000;
/** svix's own replay window. */
const TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;

/**
 * Resend's signature (the svix scheme): HMAC-SHA256 over
 * `${svix-id}.${svix-timestamp}.${body}` keyed with the base64 part of the
 * whsec_ secret. The header carries space-separated "v1,<base64>" entries, one
 * per active secret, so a rotation never drops an email.
 */
function signedByResend(payload: string, headers: Headers, secret: string): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures) return false;

  const sentAt = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(sentAt)) return false;
  if (Math.abs(Date.now() / 1000 - sentAt) > TIMESTAMP_TOLERANCE_SECONDS) return false;

  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${payload}`).digest();
  return signatures.split(" ").some((entry) => {
    const [version, signature] = entry.split(",");
    if (version !== "v1" || !signature) return false;
    const candidate = Buffer.from(signature, "base64");
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  });
}

/** "Name <a@b.com>", { email } or { address }, or a list of them. */
const addressSchema = z.union([
  z.string(),
  z.object({ email: z.string().nullish(), address: z.string().nullish() }).passthrough(),
]);
const addressesSchema = z.union([addressSchema, z.array(addressSchema)]).nullish();

/**
 * Resend's `email.received` event. Only the fields read here are checked;
 * anything else in it is kept as is. Older and forwarded shapes put the email
 * at the top level instead of under `data`, so both are accepted.
 */
const receivedEmailSchema = z
  .object({
    email_id: z.string().nullish(),
    message_id: z.string().nullish(),
    messageId: z.string().nullish(),
    from: addressesSchema,
    to: addressesSchema,
    subject: z.string().nullish(),
    html: z.string().nullish(),
    text: z.string().nullish(),
    headers: z.union([z.record(z.unknown()), z.array(z.unknown())]).nullish(),
  })
  .passthrough();
const eventSchema = z.object({ type: z.string().nullish(), data: z.unknown() }).passthrough();

type Addresses = z.infer<typeof addressesSchema>;

/** The first plain address: "Boatsetter <leads@boatsetter.com>" → "leads@boatsetter.com". */
function firstAddress(value: Addresses): string | null {
  if (!value) return null;
  if (Array.isArray(value)) return value.length > 0 ? firstAddress(value[0]) : null;
  if (typeof value === "object") return firstAddress(value.email ?? value.address ?? null);
  const address = (value.match(/<([^>]+)>/)?.[1] ?? value).trim();
  return address || null;
}

/** The Message-ID header, from a { name: value } map or a [{ name, value }] list. */
function messageIdHeader(headers: z.infer<typeof receivedEmailSchema>["headers"]): string | null {
  if (!headers) return null;
  if (Array.isArray(headers)) {
    for (const entry of headers) {
      const header = entry as { name?: unknown; value?: unknown } | null;
      if (
        typeof header?.name === "string" &&
        header.name.toLowerCase() === "message-id" &&
        typeof header.value === "string"
      ) {
        return header.value;
      }
    }
    return null;
  }
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === "message-id" && typeof value === "string") return value;
  }
  return null;
}

/**
 * Receives one delivery:
 * 1. Checks the signature, then reads the email from the event, fetching its
 *    body from Resend when the event has none (fetchReceivedEmailFlow).
 * 2. storeInboundEmail stores it raw, deduped on its Message-ID, before
 *    anything parses it.
 * 3. Whenever the store says it still needs ingesting (a new email, or a
 *    redelivery of one whose ingest failed or never finished),
 *    ingestMarketplaceEmailFlow turns it into an inquiry, or marks it ignored
 *    when the sender isn't a marketplace.
 * An ingest that failed throws, so the route answers 500 and Resend delivers
 * the email again: that redelivery is the retry, and a lead is never dropped.
 * Anything that isn't an email we can store is acknowledged and skipped.
 */
export async function receiveInboundEmail(
  payload: string,
  headers: Headers
): Promise<Record<string, unknown>> {
  const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
  if (!secret) throw new Error("RESEND_INBOUND_WEBHOOK_SECRET is not set: refusing inbound email");
  if (payload.length > MAX_BODY_BYTES) throw new UserFacingError("Payload too large");
  if (!signedByResend(payload, headers, secret)) throw new AccessDenied("Invalid signature", 401);

  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    throw new UserFacingError("Invalid JSON");
  }

  const event = eventSchema.safeParse(raw);
  if (event.success && event.data.type && event.data.type !== "email.received") {
    return { ok: true, skipped: `not an inbound email (${event.data.type})` };
  }
  const email = receivedEmailSchema.safeParse(
    event.success && event.data.data !== undefined ? event.data.data : raw
  );
  if (!email.success) return { ok: true, skipped: "unrecognized payload" };

  const data = email.data;
  const fromAddress = firstAddress(data.from);
  if (!fromAddress) return { ok: true, skipped: "unrecognized payload" };
  const body =
    !data.html && !data.text && data.email_id
      ? await fetchReceivedEmailFlow(data.email_id)
      : { html: data.html ?? null, text: data.text ?? null, headers: null, messageId: null };
  // The RFC Message-ID dedupes redeliveries and the same email forwarded twice;
  // Resend's own ids stand in when it has none.
  const resendId = data.email_id ?? headers.get("svix-id");
  const messageId =
    data.message_id ||
    data.messageId ||
    body.messageId ||
    messageIdHeader(data.headers) ||
    messageIdHeader(body.headers) ||
    (resendId ? `resend:${resendId}` : null);
  if (!messageId) return { ok: true, skipped: "unrecognized payload" };

  const stored = await runUseCase(
    storeInboundEmail,
    {
      messageId,
      fromAddress,
      toAddress: firstAddress(data.to),
      subject: data.subject ?? null,
      rawHtml: body.html,
      rawText: body.text,
    },
    ACTOR
  );
  if (!stored.needsIngest) {
    return { ok: true, inboundEmailId: stored.inboundEmailId, duplicate: !stored.created };
  }

  const ingest = await ingestMarketplaceEmailFlow(stored.inboundEmailId);
  if (ingest.method === "FAILED" && !ingest.inquiryId) {
    throw new Error(
      `Inbound email ${stored.inboundEmailId} is stored but its ingest failed; Resend will deliver it again.`
    );
  }
  return {
    ok: true,
    inboundEmailId: stored.inboundEmailId,
    inquiryId: ingest.inquiryId,
    method: ingest.method,
  };
}
