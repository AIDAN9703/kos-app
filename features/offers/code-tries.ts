import "server-only";

import { RuleError, UserFacingError } from "@/shared/lib/errors";
import {
  checkRateLimit,
  getClientIp,
  giveBackTries,
  TEN_MINUTES,
} from "@/shared/lib/utils/rate-limit";
import { cleanOfferCode } from "./domain/offer-rules";
import type { OfferProblem } from "./offer.types";

/**
 * Codes can't be guessed: a code that isn't one costs an address twenty tries of its two hundred
 * in ten minutes, so ten wrong ones and it has to wait. A code that works costs one, and so does
 * the same wrong one asked again, so a guest whose price is asked again at each change never gets
 * near it. The twenty are taken before the code is looked up and the rest given back after, so
 * many sent at once are no way round it. Per server, as every checkRateLimit.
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

/**
 * Ask before looking a code up: it takes what a wrong one costs, and codeTried gives back what a
 * real one doesn't. False: say TOO_MANY_TRIES, and don't look.
 */
export async function mayTryCode(): Promise<boolean> {
  const key = await keyOf();
  let allowed = true;
  for (let n = 0; n < WRONG_CODE_TRIES; n += 1) {
    allowed = checkRateLimit(key, { limit: TRIES, windowMs: TEN_MINUTES }).allowed;
  }
  if (!allowed) giveBackTries(key, WRONG_CODE_TRIES);
  return allowed;
}

/**
 * After the look mayTryCode allowed. `real`: the answer was anything but NOT_VALID, since any other
 * problem means there is such a code. A wrong one keeps its whole cost the first time it's asked.
 */
export async function codeTried(typed: string, real: boolean): Promise<void> {
  const key = await keyOf();
  const first = () => {
    const thisCode = `${key}:${cleanOfferCode(typed).slice(0, 20)}`;
    return checkRateLimit(thisCode, { limit: 1, windowMs: TEN_MINUTES }).allowed;
  };
  if (real || !first()) giveBackTries(key, WRONG_CODE_TRIES - 1);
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
  let real = true;
  try {
    return await book();
  } catch (error) {
    real = !(
      error instanceof RuleError && error.violations.some((v) => v.code === "OFFER_NOT_VALID")
    );
    throw error;
  } finally {
    await codeTried(code, real);
  }
}
