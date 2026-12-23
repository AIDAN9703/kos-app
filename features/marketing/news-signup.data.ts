import "server-only";

import { z } from "zod";

import { NEWS_SOURCE } from "@/features/customers/domain/list-only";
import { findOrCreateCustomer } from "@/features/customers/use-cases";
import { systemActor } from "@/shared/lib/auth/actor";
import { parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { checkRateLimit, getClientIp, TEN_MINUTES } from "@/shared/lib/utils/rate-limit";
import { emailSchema } from "@/shared/lib/validation/common";
import { NEWS_HIDDEN_FIELD } from "./domain/email-words";
import { isRealEmail, NEWS_FORM_CONSENT_SOURCE } from "./domain/mailable";

/**
 * The news page's "Stay in the loop" form: an address joins the mailing list
 * (rule 14.2). Nobody is signed in, so it acts as the website, as the inquiry
 * forms do (features/inquiries/public-inquiry.data.ts), and it can't tell
 * whose address was typed.
 */

const newsSignupSchema = z.object({
  email: z
    .string({ error: "Enter your email address." })
    .trim()
    .toLowerCase()
    .min(1, "Enter your email address.")
    .max(254, "That email address is too long.")
    .pipe(emailSchema),
});

/** A bot filled in the field people never see. */
function isBot(raw: unknown): boolean {
  const value = (raw as Record<string, unknown> | null)?.[NEWS_HIDDEN_FIELD];
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Puts an address on the mailing list, with how it came on record: a new
 * address becomes a list-only customer, and a known one keeps everything it
 * has. An unsubscribe stays, whatever put it there: anyone can type an
 * address, so only the News switch in the person's profile lifts one
 * (isOwnYes), and the form's answer says so to everyone. It returns nothing,
 * whatever it found, so that answer says nothing about any address; a
 * bot and a booking site's relay address get that answer too, and nothing is
 * saved. Five sends per connection every ten minutes; past that the sender is
 * asked to wait. There is no limit per address: it would answer differently
 * for one, and joining twice changes nothing.
 */
export async function joinNews(raw: unknown): Promise<void> {
  if (isBot(raw)) return;
  const { email } = parseOrThrow(newsSignupSchema, raw);
  const ip = await getClientIp();
  if (!checkRateLimit(`news-signup:ip:${ip}`, { limit: 5, windowMs: TEN_MINUTES }).allowed) {
    throw new UserFacingError("You've sent a few already. Please try again in a few minutes.", 409);
  }
  if (!isRealEmail(email)) return;
  await runUseCase(
    findOrCreateCustomer,
    {
      name: "",
      email,
      source: NEWS_SOURCE,
      marketingConsent: { given: true, source: NEWS_FORM_CONSENT_SOURCE },
    },
    systemActor("website form: news")
  );
}
