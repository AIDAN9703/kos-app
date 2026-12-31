/**
 * Where an emailed code is asked for: to sign in, or to confirm the signed-in
 * account's email. Pure, so the server's rules (auth.ts) and the browser's
 * bot check (instrumentation-client.ts) name the same address.
 */

/** Better Auth's path, as its hooks see it. */
export const CODE_SEND_PATH = "/email-otp/send-verification-otp";

/** The same endpoint as the browser calls it. */
export const CODE_SEND_URL_PATH = `/api/auth${CODE_SEND_PATH}`;
