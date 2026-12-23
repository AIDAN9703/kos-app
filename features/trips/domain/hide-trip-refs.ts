import { RuleError, SlotTakenError, type RuleViolation } from "@/shared/lib/errors";

/**
 * What a viewer who sees only their own trips (outside brokers) reads about a
 * clash with something else: no other trip's KOS number, and none of the words
 * on the owner's other calendars. That covers what a write tells them (errors
 * and warnings) and their trip's timeline. Staff who see every trip keep the
 * full wording: trip:view-all on their own roles for a write, the portal's view
 * for the page (as the composer's preview and owner names go). Pure.
 */

/** "Kismet's captain, Sam, is on KOS-1042, KOS-1043 at that time." */
const CAPTAIN_ON_TRIPS = / is on KOS-\d+(?:, KOS-\d+)* at that time\.$/;

/** holdTripDates' staff wording, which quotes the imported events' titles. */
const IMPORTED_EVENTS = /^(.+?)'s imported calendar has [\s\S]* at this time\./;

/** The same two in a timeline's text: a stage change's content, a clash's summary. */
const CAPTAIN_ON_TRIPS_IN_TEXT = / is on KOS-\d+(?:, KOS-\d+)* at that time\./g;
// [\s\S]: an imported title can hold a line break (iCal SUMMARY's \n).
const IMPORTED_TITLE_IN_TEXT = / has "[\s\S]*" at this trip's time\./g;

function forOwnTripsOnly(v: RuleViolation): RuleViolation {
  if (v.code === "CAPTAIN_BUSY") {
    const message = CAPTAIN_ON_TRIPS.test(v.message)
      ? v.message.replace(CAPTAIN_ON_TRIPS, " is on another trip at that time.")
      : "The captain is on another trip at that time.";
    return { ...v, message };
  }
  if (v.code === "IMPORTED_CLASH" && !v.hard) {
    const boats = IMPORTED_EVENTS.exec(v.message)?.[1];
    if (boats === undefined && !v.message.includes("imported calendar has")) return v;
    return { ...v, message: `Another calendar has ${boats ?? "the boat"} booked at that time.` };
  }
  return v;
}

/** Where the guest used a code up, on a trip that isn't this viewer's (spentCodeNote). */
const CODE_USED_ON_IN_TEXT = /( already (?:used [A-Z0-9]+ on|booked)) KOS-\d+\./g;

/** A timeline line's text for that viewer: other trips and imported titles left out. */
export function hideTripRefsInText(text: string): string;
export function hideTripRefsInText(text: string | null): string | null;
export function hideTripRefsInText(text: string | null): string | null {
  if (text === null) return null;
  return text
    .replace(CAPTAIN_ON_TRIPS_IN_TEXT, " is on another trip at that time.")
    .replace(IMPORTED_TITLE_IN_TEXT, " has an event at this trip's time.")
    .replace(CODE_USED_ON_IN_TEXT, "$1 another trip.");
}

/** The violations as a viewer who sees only their own trips may read them. */
export function hideTripRefsInViolations(
  violations: readonly RuleViolation[],
  seesAllTrips: boolean
): RuleViolation[] {
  return seesAllTrips ? [...violations] : violations.map(forOwnTripsOnly);
}

/**
 * The error a write threw, for that viewer: a clash keeps its message but
 * loses the trips it clashed with (their numbers), and a rule error's
 * captain and imported-calendar wording is rewritten. Anything else, and
 * everything for staff who see every trip, passes through.
 */
export function hideOtherTripRefs(error: unknown, seesAllTrips: boolean): unknown {
  if (seesAllTrips) return error;
  if (error instanceof SlotTakenError) {
    return error.conflicts.length === 0 ? error : new SlotTakenError([], error.message);
  }
  if (error instanceof RuleError) {
    const violations = error.violations.map(forOwnTripsOnly);
    return violations.every((v, i) => v === error.violations[i])
      ? error
      : new RuleError(violations);
  }
  return error;
}

/**
 * Runs a write a broker can reach. A clash it throws, and the warnings it
 * returns, read as hideOtherTripRefs and hideTripRefsInViolations say.
 */
export async function ownTripsOnly<T>(seesAllTrips: boolean, work: () => Promise<T>): Promise<T> {
  let result: T;
  try {
    result = await work();
  } catch (error) {
    throw hideOtherTripRefs(error, seesAllTrips);
  }
  if (seesAllTrips || !hasWarnings(result)) return result;
  return { ...result, warnings: hideTripRefsInViolations(result.warnings, false) };
}

function hasWarnings<T>(result: T): result is T & { warnings: RuleViolation[] } {
  return (
    typeof result === "object" &&
    result !== null &&
    Array.isArray((result as { warnings?: unknown }).warnings)
  );
}
