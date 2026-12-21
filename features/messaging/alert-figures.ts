import type { TeamAlert } from "./alerts";

/**
 * Team alerts carry no amounts (Luke's rule, staff roles spec 11): a team
 * email or text never shows a dollar figure, whoever reads it (the trip's
 * owner, the team inbox, a broker). Where an alert is about money, it says
 * where to see the figures instead ("Open the trip to see the figures."),
 * and the page behind its link shows them to who may see them. Guest and
 * owner emails are about their own money and keep it. Pure.
 */

/** A dollar figure as the app writes one: "$1,040.00", "-$500.00", "−$320.00", "+$2,140.00", "$80". */
const AMOUNT = /[-−+]?\$\s?\d[\d,]*(?:\.\d+)?/g;

/** Whether the text holds a dollar figure. */
export function hasAmount(text: string | null | undefined): boolean {
  return typeof text === "string" && new RegExp(AMOUNT.source).test(text);
}

/** Where the reader opens the figures an alert leaves out. */
export type FiguresPlace = "trip" | "lead" | "boat" | "owner" | "admin";

const FIGURES_WORDS: Record<FiguresPlace, string> = {
  trip: "Open the trip to see the figures.",
  lead: "Open the lead to see the figures.",
  boat: "Open the boat to see the figures.",
  owner: "Open the owner's page to see the figures.",
  admin: "Open it in admin to see the figures.",
};

/** "Open the trip to see the figures." */
export function figuresSentence(place: FiguresPlace): string {
  return FIGURES_WORDS[place];
}

/** The page an alert links to, as a place: its trip, else its lead, else admin. */
function placeOf(a: Pick<TeamAlert, "tripId" | "inquiryId">): FiguresPlace {
  if (a.tripId) return "trip";
  return a.inquiryId ? "lead" : "admin";
}

/** Every dollar figure in the text reads "an amount": "Need $2,500 net" → "Need an amount net". */
export function scrubAmounts(text: string): string {
  return text.replace(AMOUNT, "an amount");
}

const scrub = scrubAmounts;

/** Nothing but figures (and signs or arrows between them): "$250.00", "$80 → $95". */
const onlyFigures = (text: string) => !/\p{L}/u.test(text.replace(AMOUNT, ""));

/**
 * The alert as a team email may carry it. The alerts are written without
 * amounts (one about money says `figures`); this is the net under them, run
 * when an alert is sent and again when it's rendered (a retry of an older
 * row). A line that is only a figure goes; an amount anywhere else (the
 * subject, the heading, the note, a guest's message) reads "an amount". When
 * it takes anything out, the email says where to see the figures. An alert
 * with no amount comes back as it is.
 */
export function withoutAmounts(a: TeamAlert): TeamAlert {
  if (
    ![a.subject, a.heading, a.note, ...a.lines.flatMap((l) => [l.label, l.value])].some(hasAmount)
  ) {
    return a;
  }
  const lines = a.lines.flatMap((l) => {
    if (!hasAmount(l.label) && !hasAmount(l.value)) return [l];
    if (l.value === null || onlyFigures(l.value)) return [];
    return [{ label: scrub(l.label), value: scrub(l.value) }];
  });
  return {
    ...a,
    subject: scrub(a.subject),
    heading: scrub(a.heading),
    lines,
    ...(a.note === undefined ? {} : { note: scrub(a.note) }),
    figures: a.figures ?? placeOf(a),
  };
}
