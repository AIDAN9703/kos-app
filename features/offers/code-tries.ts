import "server-only";

import { RuleError, UserFacingError } from "@/shared/lib/errors";
import { checkRateLimit, getClientIp, TEN_MINUTES } from "@/shared/lib/utils/rate-limit";
import { cleanOfferCode } from "./domain/offer-rules";
import type { OfferProblem } from "./offer.types";

/**
 * Codes can't be guessed: a code that isn't one costs an address twenty tries of its two hundred
 * in ten minutes, so ten wrong ones and it has to wait. A code that works costs one, and so does
 * the same wrong one asked again, so a guest whose price is asked again at each change never gets
 * near it. Per server, as every checkRateLimit.
 */
const TRIES = 200;
const WRONG_CODE_TRIES = 20;

export const TOO_MANY_TRIES = "Too many tries. Wait a few minutes, then try the code again.";
/** The same when they press to book: guests on one Wi-Fi share its tries, and this one's code may be fine. */
export const BOOK_WITHOUT_IT =
  "We can't check your code right now. Wait a few minutes, or remove it and book without it.";

/** What a price says about a code once its address has run out of tries. The code wasn't looked at. */
export const TRIED_TOO_OFTEN: OfferProblem = { reason: "NOT_VALID", message: TOO_MANY_TRIES };

const keyOf = async () => `offer-code:ip:${await getClientIp()}`;

async function spend(tries: number): Promise<boolean> {
  const key = await keyOf();
  let allowed = true;
  for (let n = 0; n < tries; n += 1) {
    allowed = checkRateLimit(key, { limit: TRIES, windowMs: TEN_MINUTES }).allowed;
  }
  return allowed;
}

/** Ask before looking a code up. False: say TOO_MANY_TRIES, and don't look. */
export function mayTryCode(): Promise<boolean> {
  return spend(1);
}

/** The code just looked up isn't valid (NOT_VALID). Any other problem means it's a real one. */
export async function countWrongCode(typed: string): Promise<void> {
  const key = `${await keyOf()}:${cleanOfferCode(typed).slice(0, 20)}`;
  const first = checkRateLimit(key, { limit: 1, windowMs: TEN_MINUTES }).allowed;
  if (first) await spend(WRONG_CODE_TRIES - 1);
}

/**
 * Runs a guest's booking that carries a code under the same limit, so the booking can't be used to
 * guess codes either. Without a code it just runs.
 */
export async function withCodeTry<T>(
  code: string | null | undefined,
  book: () => Promise<T>
): Promise<T> {
  if (!code) return book();
  if (!(await mayTryCode())) throw new UserFacingError(BOOK_WITHOUT_IT, 409);
  try {
    return await book();
  } catch (error) {
    const wrong =
      error instanceof RuleError && error.violations.some((v) => v.code === "OFFER_NOT_VALID");
    if (wrong) await countWrongCode(code);
    throw error;
  }
}
