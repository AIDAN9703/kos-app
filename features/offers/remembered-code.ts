import "server-only";

import { cookies } from "next/headers";
import { cleanOfferCode, OFFER_CODE } from "./domain/offer-rules";

/**
 * The code from a link (/offer/HOLIDAY), remembered on this browser for 30 days. Not a use of it
 * and no proof it works: every price and booking asks again. Pages that are cached must not read
 * it while they render (that would make them dynamic): a small client component asks for the line
 * instead (myOfferLine).
 */
export const OFFER_CODE_COOKIE = "kos_offer";

const THIRTY_DAYS = 60 * 60 * 24 * 30;
/** After the code in the cookie, once `told`. No code has a dot in it. */
const TOLD = ".told";

export interface RememberedCode {
  code: string;
  /** They've read that it doesn't work for now, so it isn't said again until it works. */
  told: boolean;
}

/** The remembered code, or null. */
export async function readRememberedCode(): Promise<RememberedCode | null> {
  const value = (await cookies()).get(OFFER_CODE_COOKIE)?.value ?? "";
  const told = value.endsWith(TOLD);
  const code = cleanOfferCode(told ? value.slice(0, -TOLD.length) : value);
  return OFFER_CODE.test(code) ? { code, told } : null;
}

/**
 * Remembers a code for 30 days, in place of any other. What can't be a code is left alone, and
 * answers false. Route handlers and server actions only: Next can't set a cookie while it renders.
 */
export async function rememberCode(typed: string, told = false): Promise<boolean> {
  const code = cleanOfferCode(typed);
  if (!OFFER_CODE.test(code)) return false;
  (await cookies()).set(OFFER_CODE_COOKIE, told ? code + TOLD : code, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: THIRTY_DAYS,
  });
  return true;
}

/** Forgets it. Route handlers and server actions only. */
export async function forgetCode(): Promise<void> {
  (await cookies()).delete(OFFER_CODE_COOKIE);
}
