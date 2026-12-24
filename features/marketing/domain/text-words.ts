/**
 * What someone ticks to get texts from KOS (rules 14.1, 14.9): two boxes, both empty to begin
 * with, and one line under them. Trip texts and offers are separate yeses: carriers check that, and
 * neither stands in for the other. These words are saved with each yes to offers, so a change here
 * never rewrites what someone agreed to. Carriers approve them too (docs/BUSINESS-RULES.md 14.9):
 * they can't change without a new registration.
 */
export const TRIP_TEXTS_LABEL = "Text me about my request and trips";
export const OFFER_TEXTS_LABEL = "Text me offers and news";

/** The line that goes with a box or a switch. `number`: "the number above", or the number itself. */
export const textTerms = (number: string) =>
  `Automated texts from KOS Yachts to ${number}. Consent is not a condition of purchase. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help.`;
export const TEXT_TERMS = textTerms("the number above");

/** The words someone agreed to when they ticked the offers box, as the history keeps them. */
export const OFFER_TEXTS_AGREEMENT = `${OFFER_TEXTS_LABEL}. ${TEXT_TERMS}`;

/** The switch in someone's own profile, and the words they agreed to when they turned it on. */
export const OFFER_TEXTS_SWITCH = "Offers and news by text";
export const offerTextsSwitchAgreement = (number: string) =>
  `${OFFER_TEXTS_SWITCH}. ${textTerms(number)}`;
