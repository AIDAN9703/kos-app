/**
 * What people are told about marketing email (rule 14.2), written once: the
 * line where they give KOS Yachts their email, the news form, the privacy and
 * terms pages, the foot of every marketing email, and the unsubscribe page.
 * Marketing email is on for everyone who gives their email (whyNotMailed in
 * mailable.ts), so these have to say so wherever one is asked for, and say how
 * to stop. Change them with the rule. They never speak for texts, which have
 * their own agreement (rule 14.1). Pure, and safe in the browser.
 */

/**
 * The line right by the button, by form. "Terms" and "Privacy Policy" in it
 * become links (EmailOffersLine).
 * - `agree`: making an account, or signing in where a new email makes one.
 * - `also`: a form that already asks them to agree to the terms.
 * - `join`: the news page's form.
 */
export const OFFERS_LINES = {
  agree:
    "By continuing you agree to our Terms and Privacy Policy, and to offers and news by email. Unsubscribe anytime.",
  also: "You'll also get offers and news by email. Unsubscribe anytime.",
  join: "You'll get offers and news by email. Unsubscribe anytime. See our Privacy Policy.",
} as const;
export type OffersLine = keyof typeof OFFERS_LINES;

/** The privacy page and the terms, word for word the same: who gets it, and how to stop. */
export const OFFERS_POLICY =
  "When you give us your email to sign up, book, ask us a question or join our list, you also agree to get offers and news from KOS Yachts by email. To stop, use the Unsubscribe link in any of them, or turn off News and offers in your profile settings. We'll still email you about your own trips.";

/** The foot of every marketing email, over its Unsubscribe link. */
export const WHY_THIS_EMAIL =
  "You're getting this because you signed up, booked, asked us a question or joined our list.";

/**
 * The news form's one answer, whatever the address: new, known, on the list
 * or unsubscribed. The line under it says how someone who unsubscribed gets
 * back on, which the form can't do for them (NewsJoined).
 */
export const ON_THE_LIST = "Thanks. You're on the list.";

/** The news form's hidden field. People never see it; a bot fills it in. */
export const NEWS_HIDDEN_FIELD = "website";

/** The unsubscribe page, when the button didn't get through. */
export const UNSUBSCRIBE_FAILED =
  "That didn't go through, so you're still subscribed. Please try again.";
