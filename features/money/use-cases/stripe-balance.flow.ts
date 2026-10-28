import { kosAvailableCents } from "@/features/owner-payouts/stripe-connect";

/** How long Money waits for Stripe before showing To pay without the balance check. */
const STRIPE_WAIT_MS = 4_000;

/**
 * KOS's available Stripe balance, for To pay's "Stripe balance short"
 * (PORTALS 9.9). Read-only. Null when Stripe isn't set up here, didn't
 * answer in time or refused: the page then shows no warning rather than a
 * wrong one.
 */
export async function kosAvailableCentsFlow(): Promise<number | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      kosAvailableCents(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), STRIPE_WAIT_MS);
      }),
    ]);
  } catch (error) {
    console.error("[Money] Couldn't read the Stripe balance", error);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
