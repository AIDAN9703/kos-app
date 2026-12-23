import "server-only";

import { db } from "@/database/client";
import { recordConsent } from "@/features/customers/use-cases";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { nowAtWelcomedAddress } from "./queries/welcome.reads";
import { customerIdOfLink } from "./unsubscribe-link";

/**
 * KOS's own unsubscribe link (rule 14.2), for the emails that go out one by one: the welcome email.
 * Campaigns keep Resend's. Nobody is signed in: the link's signature is what says whose it is. It
 * never says who that is, or whether they were still subscribed.
 */

/** Whether the page has a button to show. It reads nothing, so opening the link says nothing. */
export function unsubscribeLinkWorks(token: string): boolean {
  return customerIdOfLink(token) !== null;
}

/**
 * Stops marketing email to the person whose link it is, and Resend hears it with the next sync.
 * Again changes nothing. When their record was deleted and they're back in KOS under a new one, it
 * stops there. False when the link isn't one of KOS's, or nobody has that address any more.
 */
export async function unsubscribeByLink(token: string): Promise<boolean> {
  const customerId = customerIdOfLink(token);
  if (!customerId) return false;
  if (await unsubscribe(customerId)) return true;
  const again = await nowAtWelcomedAddress(db, customerId);
  return again !== null && unsubscribe(again);
}

/** False when there's no such guest record. */
async function unsubscribe(customerId: string): Promise<boolean> {
  try {
    await runUseCase(
      recordConsent,
      { customerId, kind: "MARKETING_EMAIL", given: false, source: "unsubscribe link" },
      systemActor("unsubscribe link")
    );
  } catch (error) {
    if (error instanceof AccessDenied) return false;
    throw error;
  }
  return true;
}
