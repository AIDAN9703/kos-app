import { authSecret } from "@/shared/lib/auth/auth-secret";
import { isProductionDeployment } from "@/shared/lib/config";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { customerIdOfToken, unsubscribeToken } from "./domain/unsubscribe-token";

/**
 * The unsubscribe link's secret and addresses. The auth secret signs it (the HMAC is labelled, so
 * it never doubles as anything else). Off production a fixed development secret stands in when none
 * is set; production refuses to sign without one.
 */
function secret(): string {
  const value = authSecret();
  if (value) return value;
  if (isProductionDeployment()) throw new Error("BETTER_AUTH_SECRET is not set");
  return "kos-development-unsubscribe-links";
}

export interface UnsubscribeLinks {
  /** The page the email's Unsubscribe link opens. Opening it changes nothing: its button does. */
  page: string;
  /** Where a mail app's own Unsubscribe button posts (the List-Unsubscribe header). */
  oneClick: string;
}

export function unsubscribeLinks(customerId: string): UnsubscribeLinks {
  const token = unsubscribeToken(secret(), customerId);
  return {
    page: `${getBaseUrl()}/unsubscribe/${token}`,
    oneClick: `${getBaseUrl()}/api/unsubscribe/${token}`,
  };
}

/** The customer whose link this is, or null when KOS didn't make it. */
export function customerIdOfLink(token: string): string | null {
  return customerIdOfToken(secret(), token);
}
