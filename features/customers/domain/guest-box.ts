/**
 * A broker's guest box (rule 13.3): an email or phone that is any
 * other customer's is refused in these words, and nothing about that
 * customer is shown. findOrCreateCustomer throws them; the composer shows
 * them at the guest box. Client-safe, so both sides share them.
 */
export const ALREADY_A_GUEST = "Already a KOS guest. Ask the team to add this trip for you.";
