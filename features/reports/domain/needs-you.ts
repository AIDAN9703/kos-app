import { formatInTimeZone } from "date-fns-tz";
import { jobLateAt, jobSchedule, jobTitle, stepLabel } from "@/features/jobs/domain/job-words";
import { declineEscalatesAt } from "@/features/jobs/domain/working-hours";
import {
  HIDDEN_OWNER,
  ownerNameFor,
  ownerShortName,
} from "@/features/owner-accounts/domain/owner-name";
import { lastLocalDay, payoutDay } from "@/features/owner-payouts/domain/payout-date";
import type { AttentionFlag } from "@/features/trips/domain/attention";
import {
  awaitsOwner,
  declineWords,
  ownerJob,
  type OwnerJobFacts,
} from "@/features/trips/domain/owner-job";
import {
  diffDays,
  localDate,
  startOfLocalDay,
  addDays,
  TEAM_TIMEZONE,
  type LocalDate,
} from "@/shared/domain/local-time";
import type { OwnerDeclineReason, TripStage } from "@/shared/domain/values";
import { formatCents } from "@/shared/money";
import { plural } from "@/shared/lib/utils/plural";
import { dayWords } from "@/shared/domain/when-words";
import { teamTime, withZoneIfAway } from "@/shared/domain/zone";

/**
 * Needs you (PORTALS 9.1): every job that needs a person, as one row each,
 * for the bell. The reads gather the facts; this module turns them
 * into rows, sorts them into Now, Today and This week, and decides who sees
 * which (Mine or Everyone). Pure and client-safe: the bell, Trips' Next and the
 * door all ask it, so they can't disagree.
 *
 * To add a kind of row (wave 5's "Stripe balance short"): add its type to
 * NEEDS_YOU_TYPES, its facts to NeedsYouFacts, and a builder in
 * buildNeedsYouRows.
 */

export type NeedsYouKind = "guest" | "owner" | "crew" | "money" | "system";
export type NeedsYouGroup = "now" | "today" | "week";

/**
 * Every kind of row: its chip, and whether it's always Now. The chip names
 * who the job is about. "Not confirmed" is Owner: by the time it shows, a
 * missing captain has its own Crew row (buildNeedsYouRows drops the trip's),
 * so what's left is the owner's OK still to come.
 */
const NEEDS_YOU_TYPES = {
  LEAD_REPLY: { kind: "guest", alwaysNow: false },
  REQUEST_REPLY: { kind: "guest", alwaysNow: false },
  GUEST_TEXT: { kind: "guest", alwaysNow: true },
  HOLD_EXPIRING: { kind: "guest", alwaysNow: false },
  OWNER_OK: { kind: "owner", alwaysNow: false },
  OWNER_NO_ANSWER: { kind: "owner", alwaysNow: true },
  OWNER_DECLINED: { kind: "owner", alwaysNow: true },
  OWNER_DATE_TAKEN: { kind: "owner", alwaysNow: true },
  OWNER_CALL: { kind: "owner", alwaysNow: true },
  IMPORT_CLASH: { kind: "owner", alwaysNow: true },
  INSURANCE_EXPIRING: { kind: "owner", alwaysNow: false },
  NO_CAPTAIN: { kind: "crew", alwaysNow: false },
  NOT_CONFIRMED_SOON: { kind: "owner", alwaysNow: false },
  BALANCE_OVERDUE: { kind: "money", alwaysNow: true },
  PAID_NOT_RESERVED: { kind: "money", alwaysNow: true },
  REFUND_DUE: { kind: "money", alwaysNow: true },
  REFUND_NEEDS_REVIEW: { kind: "money", alwaysNow: false },
  DISPUTE_OPEN: { kind: "money", alwaysNow: true },
  PAYMENT_ON_CLOSED_TRIP: { kind: "money", alwaysNow: true },
  OWNER_PAY_MISSING: { kind: "money", alwaysNow: false },
  OWNER_PAY_DECISION: { kind: "money", alwaysNow: false },
  ZELLE_DUE: { kind: "money", alwaysNow: false },
  PAY_TO_RELEASE: { kind: "money", alwaysNow: false },
  PAYOUT_APPROVAL: { kind: "money", alwaysNow: true },
  PAYOUT_FAILED: { kind: "money", alwaysNow: true },
  MESSAGE_FAILED: { kind: "system", alwaysNow: true },
  STRIPE_EVENT_FAILED: { kind: "system", alwaysNow: true },
  JOB_FAILED: { kind: "system", alwaysNow: true },
  JOB_LATE: { kind: "system", alwaysNow: true },
} as const satisfies Record<string, { kind: NeedsYouKind; alwaysNow: boolean }>;

type NeedsYouType = keyof typeof NEEDS_YOU_TYPES;

export const NEEDS_YOU_KIND_LABELS: Record<NeedsYouKind, string> = {
  guest: "Guest",
  owner: "Owner",
  crew: "Crew",
  money: "Money",
  system: "System",
};

export const NEEDS_YOU_GROUP_LABELS: Record<NeedsYouGroup, string> = {
  now: "Now",
  today: "Today",
  week: "This week",
};

const GROUP_ORDER: readonly NeedsYouGroup[] = ["now", "today", "week"];

/** The staff member working the deal (Assigned). */
export interface Assignee {
  userId: string;
  name: string;
}

/**
 * The row's one gold button. `open` goes to a page; the others open a dialog
 * (Trips' Next; the bell's rows just open the record). `wait` is no button: a
 * job only a super admin can do, said in words (waitingForSuperAdmin).
 */
export type NeedsYouAction =
  | { do: "open"; label: string; href: string; external?: boolean }
  | { do: "wait"; label: string }
  | {
      do: "answer-for-owner";
      label: string;
      tripId: string;
      tripBoatId: string;
      stage: TripStage;
      boatName: string;
      /** The owner as staff say it (ownerShortName): "Harbor Line", "KOS fleet". */
      ownerName: string;
      fleet: boolean;
    }
  | { do: "assign-captain"; label: string; tripId: string; tripBoatId: string; boatName: string }
  | {
      do: "mark-sent";
      label: string;
      ownerAccountId: string;
      ownerName: string;
      tripBoatId: string;
      tripRef: string;
      boatName: string;
      amountCents: number;
      zelleContact: string | null;
    }
  | {
      /** Release one trip boat's direct deposit (B37). */
      do: "release";
      label: string;
      tripBoatId: string;
      ownerName: string;
      tripRef: string;
      boatName: string;
      amountCents: number;
      bankLast4: string | null;
    }
  | {
      do: "nudge";
      label: string;
      tripId: string;
      guestFirstName: string;
      email: string | null;
      phone: string | null;
      canText: boolean;
      holdHours: number;
    }
  | {
      /** The balance link, sent at once: by email, and by text with consent. */
      do: "send-balance-link";
      label: string;
      tripId: string;
      email: boolean;
      sms: boolean;
    };

export interface NeedsYouRow {
  /** Stable across loads: the type and what it's about. */
  id: string;
  type: NeedsYouType;
  kind: NeedsYouKind;
  /** The bold half of the sentence. */
  title: string;
  /** The muted half: the trip, the boat, the day. */
  detail: string | null;
  /** The record the row opens. */
  href: string;
  /** The deadline, or the moment it's about. */
  at: Date;
  /** `at` is a deadline worth a countdown (a quote's hold); a reply says how long ago they asked instead. */
  deadline: boolean;
  assignee: Assignee | null;
  action: NeedsYouAction;
  /** A phone for the glass Call button, when there's someone to call. Admins' rows only. */
  call: string | null;
  tripId: string | null;
  /**
   * Gone to all admins (an owner's no nobody acted on within 4 working
   * hours, PORTALS 7.7.6): it's in every admin's Mine, not only the
   * assigned person's.
   */
  escalated: boolean;
}

// ── Facts (what the reads gather) ───────────────────────────────────────────

export interface GuestContact {
  email: string | null;
  phone: string | null;
  canText: boolean;
}

/** A trip with board flags (attentionFlags), as the board reads it. */
export interface TripFlagFacts {
  tripId: string;
  tripRef: string;
  customerName: string;
  timezone: string;
  flags: readonly AttentionFlag[];
  firstStartAt: Date | null;
  holdExpiresAt: Date | null;
  dueDate: LocalDate | null;
  balanceCents: number;
  /** What a bank payment still clearing covers (0 with none): no pay link goes out until it lands. */
  clearingCents: number;
  updatedAt: Date;
  assignee: Assignee | null;
  /** "suggested $450.00" for an owner pay decision (admins only). */
  ownerPaySuggestion?: string | null;
  /** How to reach the guest; read for a hold that's ending. */
  contact?: GuestContact | null;
}

/** A new lead nobody has replied to. */
export interface LeadFacts {
  inquiryId: string;
  customerName: string;
  createdAt: Date;
  replyDueAt: Date;
  guestCount: number | null;
  preferredDate: LocalDate | null;
  destination: string | null;
  assignee: Assignee | null;
}

/** A guest's text on a lead staff had already answered, with no answer since. */
export interface LeadTextFacts {
  inquiryId: string;
  customerName: string;
  words: string;
  at: Date;
  assignee: Assignee | null;
}

/** A guest's request to book, still Requested. */
export interface RequestFacts {
  tripId: string;
  tripRef: string;
  customerName: string;
  createdAt: Date;
  replyDueAt: Date;
  boatName: string | null;
  startsAt: Date | null;
  timezone: string;
  assignee: Assignee | null;
}

/** A boat on an upcoming open trip that still lacks the owner's OK or a captain. */
export interface TripBoatGapFacts {
  tripId: string;
  tripRef: string;
  tripBoatId: string;
  stage: TripStage;
  boatName: string;
  startsAt: Date;
  timezone: string;
  owner: { accountId: string; name: string; isHouse: boolean; phone: string | null };
  ownerOk: boolean;
  hasCaptain: boolean;
  assignee: Assignee | null;
  askedAt: Date | null;
  dueAt: Date | null;
  declinedAt: Date | null;
  declineReason: OwnerDeclineReason | null;
  dateTakenAt: Date | null;
}

/** Owner pay to send by hand (Zelle): the trip is over and the daily run won't pay it. */
export interface ZelleDueFacts {
  tripId: string;
  tripRef: string;
  tripBoatId: string;
  boatName: string;
  endsAt: Date;
  timezone: string;
  amountCents: number;
  /** `approved`: a super admin approved this Zelle (B39); until then Mark sent waits. */
  owner: { accountId: string; name: string; zelleContact: string | null; approved: boolean };
}

/** Direct deposit for a trip that's over, waiting for a super admin's Release (toReleaseCents, B37). */
export interface ReleaseDueFacts {
  tripId: string;
  tripRef: string;
  tripBoatId: string;
  boatName: string;
  endsAt: Date;
  timezone: string;
  amountCents: number;
  /** `approved`: a super admin approved their bank (B39); until then Release waits. */
  owner: { accountId: string; name: string; bankLast4: string | null; approved: boolean };
}

/** An owner's new or changed Zelle or bank, waiting for a super admin's Approve (B39). */
export interface PayoutApprovalFacts {
  ownerAccountId: string;
  ownerName: string;
  /** What waits, one line each (waitingWords). */
  waiting: string[];
  /** When the details last changed (the account's last update). */
  since: Date;
}

interface PayoutFailedFacts {
  ownerAccountId: string;
  ownerName: string;
  tripId: string;
  tripRef: string;
  boatName: string;
  reason: string | null;
  at: Date;
}

interface InsuranceFacts {
  boatId: string;
  boatName: string;
  /** The end of the last covered day on the boat's clock. */
  expiresAt: Date;
  /** The boat's zone: its last covered day is a day there. */
  timezone: string;
}

export interface FailedMessageFacts {
  messageId: string;
  channel: "EMAIL" | "SMS";
  /** Who it was for: the guest's or owner's name, else the address. */
  toName: string;
  template: string;
  subject: string | null;
  at: Date;
  tripId: string | null;
  tripRef: string | null;
  inquiryId: string | null;
  ownerAccountId: string | null;
  customerId: string | null;
}

export interface FailedStripeEventFacts {
  eventId: string;
  type: string;
  livemode: boolean;
  attempts: number;
  receivedAt: Date;
}

export interface FailedJobFacts {
  runId: string;
  job: string;
  startedAt: Date;
  failedSteps: string[];
}

/** A scheduled job with no run in twice its interval (PORTALS 10.1 row 42). */
export interface LateJobFacts {
  job: string;
  lastStartedAt: Date;
  /** When it became late (jobLateAt). */
  lateAt: Date;
}

/** A job's latest run, as job-runs.reads' latestJobRuns gives it (a skipped run is passed over there). */
interface LatestJobRunFacts {
  id: string;
  job: string;
  startedAt: Date;
  finishedAt: Date | null;
  ok: boolean | null;
  result: unknown;
}

export interface NeedsYouFacts {
  trips: TripFlagFacts[];
  leads: LeadFacts[];
  leadTexts: LeadTextFacts[];
  requests: RequestFacts[];
  gaps: TripBoatGapFacts[];
  zelle: ZelleDueFacts[];
  releases: ReleaseDueFacts[];
  approvals: PayoutApprovalFacts[];
  payoutsFailed: PayoutFailedFacts[];
  insurance: InsuranceFacts[];
  messages: FailedMessageFacts[];
  stripeEvents: FailedStripeEventFacts[];
  jobs: FailedJobFacts[];
  lateJobs: LateJobFacts[];
}

export interface NeedsYouOptions {
  now: Date;
  /** "/admin", or "/brokers" for a broker's rows. */
  base: "/admin" | "/brokers";
  /** A booked trip not confirmed this close to its start is late (policy). */
  notConfirmedAlertHours: number;
  /** A resent quote holds the dates this long (policy). */
  quoteHoldHours: number;
  /** For rows with no trip (leads, system): the home zone. */
  timezone: string;
  /** Owners by name (admins); otherwise "the owner" (PORTALS 5.1). Defaults to true. */
  seesOwners?: boolean;
}

// ── Words ───────────────────────────────────────────────────────────────────

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** No captain is a job once the trip is this close. */
const CAPTAIN_WINDOW_DAYS = 7;
/** A captain should be set a day ahead (the captain's trip-tomorrow notice). */
export const CAPTAIN_DUE_HOURS = 24;
/** A row due within this long is Today's. */
const TODAY_MS = 24 * HOUR_MS;

/**
 * "Fri, Nov 6", in the zone, as the trip pages say a day (dayWords): given
 * `now`, the year only when it isn't this year.
 */
export function dayLabel(at: Date, timezone: string, now?: Date): string {
  return now ? dayWords(at, timezone, now) : formatInTimeZone(at, timezone, "EEE, MMM d");
}

/** "Sun, Nov 8, 1:00 PM", in the zone, naming it when its clock isn't the team's ("1:00 PM CST"). */
function dayTime(at: Date, timezone: string, now: Date): string {
  return `${dayLabel(at, timezone, now)}, ${withZoneIfAway(at, timezone, "h:mm a")}`;
}

/**
 * "Sat, Nov 21" for a calendar day, with no zone shift; the year only when
 * it isn't this year on the clock in `timezone` (the team's), as dayLabel.
 */
function localDayWords(day: LocalDate, now: Date, timezone: string): string {
  const sameYear = day.slice(0, 4) === localDate(now, timezone).slice(0, 4);
  return formatInTimeZone(
    new Date(`${day}T12:00:00Z`),
    "UTC",
    sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy"
  );
}

/** "3h", "25m", "2d": how long ago, compact. */
export function ago(at: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - at.getTime()) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

/** "3h 40m" or "25m" until a deadline within a day; null otherwise. */
export function timeLeft(at: Date, now: Date): string | null {
  const ms = at.getTime() - now.getTime();
  if (ms <= 0 || ms > TODAY_MS) return null;
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "Maria Alvarez" → "Maria". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** What a Stripe event was about, in words, for the events the webhook handles. */
const STRIPE_EVENT_WORDS: Record<string, string> = {
  "checkout.session.completed": "A guest's payment",
  "checkout.session.async_payment_succeeded": "A bank payment that cleared",
  "checkout.session.async_payment_failed": "A bank payment that failed",
  "checkout.session.expired": "A payment page that expired",
  "charge.refunded": "A refund",
  "refund.created": "A new refund",
  "refund.updated": "A refund update",
  "refund.failed": "A refund that failed",
  "charge.dispute.created": "A new dispute",
  "charge.dispute.updated": "A dispute update",
  "charge.dispute.closed": "A dispute's outcome",
  "account.updated": "An owner's direct deposit setup",
  "account.application.deauthorized": "An owner disconnecting direct deposit",
  "payout.failed": "An owner's bank deposit that failed",
};

/** Any other event by what it's about: "payment_intent.created" → "A payment update". */
const STRIPE_OBJECT_WORDS: Record<string, string> = {
  checkout: "A checkout update",
  charge: "A charge update",
  payment_intent: "A payment update",
  refund: "A refund update",
  payout: "A bank deposit update",
  account: "An owner's Stripe account update",
};

/** "charge.refunded" → "A refund"; something new → "A Stripe update". */
export function stripeEventWords(type: string): string {
  return (
    STRIPE_EVENT_WORDS[type] ?? STRIPE_OBJECT_WORDS[type.split(".")[0] ?? ""] ?? "A Stripe update"
  );
}

/** "tried once", "tried twice", "tried 3 times". */
function tries(n: number): string {
  if (n <= 1) return "tried once";
  return n === 2 ? "tried twice" : `tried ${n} times`;
}

/** "guest.trip_details" → "Trip details". */
function templateWords(template: string): string {
  const words = (template.split(".").pop() ?? template).replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "today", "yesterday", or "Wed, Nov 4": when a trip ended (its last local day), from today. */
function endedWhen(endsAt: Date, timezone: string, now: Date): string {
  const days = diffDays(localDate(now, timezone), lastLocalDay(endsAt, timezone));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return dayLabel(endsAt, timezone, now);
}

/**
 * The steps of a job_run result that failed: those that threw (`error`) or
 * reported `ok: false`. Anything else in the result is ignored.
 */
export function failedStepNames(result: unknown): string[] {
  const steps = (result as { steps?: unknown } | null)?.steps;
  if (!steps || typeof steps !== "object") return [];
  return Object.entries(steps as Record<string, unknown>).flatMap(([name, outcome]) => {
    if (!outcome || typeof outcome !== "object") return [];
    const o = outcome as { error?: unknown; ok?: unknown };
    return typeof o.error === "string" || o.ok === false ? [name] : [];
  });
}

/**
 * The jobs whose latest run finished and failed since `since`, with the steps
 * that failed. A later good run clears it; a run still going says nothing yet.
 */
export function failedJobFacts(
  latest: readonly LatestJobRunFacts[],
  since: Date
): FailedJobFacts[] {
  return latest
    .filter(
      (r) => r.finishedAt !== null && r.ok === false && r.startedAt.getTime() >= since.getTime()
    )
    .map((r) => ({
      runId: r.id,
      job: r.job,
      startedAt: r.startedAt,
      failedSteps: failedStepNames(r.result),
    }));
}

/**
 * The scheduled jobs whose latest run started more than twice their interval
 * ago (jobLateAt), as of `now`. Only jobs with a schedule here; a job that
 * has never run isn't late, it's new (Settings > Automations says so).
 */
export function lateJobFacts(latest: readonly LatestJobRunFacts[], now: Date): LateJobFacts[] {
  return latest.flatMap((r) => {
    const lateAt = jobLateAt(r.job, r.startedAt);
    return lateAt && lateAt.getTime() <= now.getTime()
      ? [{ job: r.job, lastStartedAt: r.startedAt, lateAt }]
      : [];
  });
}

// ── Building rows ───────────────────────────────────────────────────────────

function row(
  type: NeedsYouType,
  subject: string,
  r: Omit<NeedsYouRow, "id" | "type" | "kind" | "deadline" | "call" | "tripId" | "escalated"> &
    Partial<Pick<NeedsYouRow, "deadline" | "call" | "tripId" | "escalated">>
): NeedsYouRow {
  return {
    id: `${type}:${subject}`,
    type,
    kind: NEEDS_YOU_TYPES[type].kind,
    deadline: false,
    call: null,
    tripId: null,
    escalated: false,
    ...r,
  };
}

function open(label: string, href: string): NeedsYouAction {
  return { do: "open", label, href };
}

/**
 * The other board flags' sentences; each opens its trip. Balance overdue, a
 * hold ending and Not confirmed have sentences of their own (tripFlagRows).
 */
const FLAG_TITLES: Partial<Record<AttentionFlag, string>> = {
  PAID_NOT_RESERVED: "Paid, not reserved",
  REFUND_DUE: "Refund due",
  REFUND_NEEDS_REVIEW: "Refund to review",
  DISPUTE_OPEN: "Dispute open",
  PAYMENT_ON_CLOSED_TRIP: "Payment on a closed trip",
  OWNER_PAY_MISSING: "Owner pay missing",
  OWNER_PAY_DECISION: "Owner pay to decide",
  IMPORT_CLASH: "Calendar clash",
};

function tripFlagRows(t: TripFlagFacts, o: NeedsYouOptions): NeedsYouRow[] {
  const href = `${o.base}/trips/${t.tripId}`;
  const openTrip = open(`Open ${t.tripRef}`, href);
  const moment = t.firstStartAt ?? t.updatedAt;
  const out: NeedsYouRow[] = [];
  for (const flag of t.flags) {
    if (flag === "BALANCE_OVERDUE") {
      const due = t.dueDate ?? localDate(o.now, t.timezone);
      const late = Math.max(1, diffDays(localDate(o.now, t.timezone), due));
      const c = t.contact;
      // While a bank payment is clearing the send is refused: the row opens the trip.
      const clearing = t.clearingCents > 0;
      const canSend = Boolean(c && (c.email || c.canText)) && !clearing;
      out.push(
        row("BALANCE_OVERDUE", t.tripId, {
          title: `Balance ${formatCents(t.balanceCents)} overdue ${plural(late, "day")}`,
          // Part of it on its way is said on the row: the whole balance isn't what's missing.
          detail: clearing
            ? `${t.tripRef} · ${t.customerName} · ${formatCents(t.clearingCents)} clearing`
            : `${t.tripRef} · ${t.customerName}`,
          href,
          at: startOfLocalDay(due, t.timezone),
          assignee: t.assignee,
          action:
            canSend && c
              ? {
                  do: "send-balance-link",
                  label: `Send ${firstName(t.customerName)} the pay link`,
                  tripId: t.tripId,
                  email: Boolean(c.email),
                  sms: c.canText,
                }
              : openTrip,
          tripId: t.tripId,
        })
      );
    } else if (flag === "HOLD_EXPIRING") {
      const ends = t.holdExpiresAt ?? moment;
      // Staff chase it before then, so it's on their clock, not the boat's.
      const sameDay = localDate(ends, TEAM_TIMEZONE) === localDate(o.now, TEAM_TIMEZONE);
      const when = teamTime(ends, sameDay ? "h:mm a" : "EEE h:mm a", t.timezone);
      const first = firstName(t.customerName);
      const c = t.contact;
      const canNudge = Boolean(c && (c.email || (c.phone && c.canText)));
      out.push(
        row("HOLD_EXPIRING", t.tripId, {
          title: `${t.customerName}'s quote ends ${when}, not paid`,
          detail: t.tripRef,
          href,
          at: ends,
          deadline: true,
          assignee: t.assignee,
          action:
            canNudge && c
              ? {
                  do: "nudge",
                  label: `Nudge ${first}`,
                  tripId: t.tripId,
                  guestFirstName: first,
                  email: c.email,
                  phone: c.phone,
                  canText: c.canText,
                  holdHours: o.quoteHoldHours,
                }
              : openTrip,
          tripId: t.tripId,
        })
      );
    } else if (flag === "NOT_CONFIRMED_SOON") {
      out.push(
        row("NOT_CONFIRMED_SOON", t.tripId, {
          title: "Not confirmed",
          detail: `${t.tripRef} · ${t.customerName} · ${dayTime(moment, t.timezone, o.now)}`,
          href,
          at: new Date(moment.getTime() - o.notConfirmedAlertHours * HOUR_MS),
          assignee: t.assignee,
          action: openTrip,
          tripId: t.tripId,
        })
      );
    } else {
      const title = FLAG_TITLES[flag];
      if (!title) continue;
      const suggestion =
        flag === "OWNER_PAY_DECISION" && t.ownerPaySuggestion ? ` (${t.ownerPaySuggestion})` : "";
      out.push(
        row(flag, t.tripId, {
          title: `${title}${suggestion}`,
          detail: `${t.tripRef} · ${t.customerName}`,
          href,
          at: moment,
          assignee: t.assignee,
          action: openTrip,
          tripId: t.tripId,
        })
      );
    }
  }
  return out;
}

function leadRow(l: LeadFacts, o: NeedsYouOptions): NeedsYouRow {
  const href =
    o.base === "/admin"
      ? `/admin/trips/leads/${l.inquiryId}`
      : `/brokers/trips/leads/${l.inquiryId}`;
  const parts = [
    l.guestCount ? plural(l.guestCount, "guest") : null,
    l.preferredDate ? localDayWords(l.preferredDate, o.now, o.timezone) : null,
    l.destination?.trim() || null,
  ].filter(Boolean);
  const asked = `asked ${ago(l.createdAt, o.now)} ago`;
  return row("LEAD_REPLY", l.inquiryId, {
    title: `Reply to ${l.customerName}`,
    detail: parts.length > 0 ? `${parts.join(", ")} · ${asked}` : asked,
    href,
    at: l.replyDueAt,
    assignee: l.assignee,
    // Reply opens the lead with its reply box ready (PORTALS 6.1 b).
    action: open("Reply", `${href}?reply=1`),
  });
}

function leadTextRow(t: LeadTextFacts, o: NeedsYouOptions): NeedsYouRow {
  const href = `${o.base}/trips/leads/${t.inquiryId}`;
  const flat = t.words.replace(/\s+/g, " ").trim();
  return row("GUEST_TEXT", t.inquiryId, {
    title: `Reply to ${t.customerName}'s text`,
    detail: `${flat.length > 80 ? `${flat.slice(0, 79).trimEnd()}…` : flat} · ${ago(t.at, o.now)} ago`,
    href,
    at: t.at,
    assignee: t.assignee,
    action: open("Reply", `${href}?reply=1`),
  });
}

function requestRow(r: RequestFacts, o: NeedsYouOptions): NeedsYouRow {
  const href = `${o.base}/trips/${r.tripId}`;
  const parts = [
    r.tripRef,
    r.boatName,
    r.startsAt ? dayLabel(r.startsAt, r.timezone, o.now) : null,
    `asked ${ago(r.createdAt, o.now)} ago`,
  ].filter(Boolean);
  return row("REQUEST_REPLY", r.tripId, {
    title: `Reply to ${r.customerName}'s request`,
    detail: parts.join(" · "),
    href,
    at: r.replyDueAt,
    assignee: r.assignee,
    action: open("Reply", href),
    tripId: r.tripId,
  });
}

/** The stages a boat's missing owner OK can be a job on: from the quote on. */
const OWNER_OK_STAGES: readonly TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED"];
const BOOKED: readonly TripStage[] = ["RESERVED", "CONFIRMED"];

/**
 * Whether a boat's missing owner OK is a job for staff now: the one rule
 * behind Needs you, Waiting on owners, the dashboard's Upcoming trips chips
 * and the owner face's Waiting on them.
 * - An owner's boat: from the quote on, until it starts.
 * - A KOS fleet boat: once the trip is booked, until it starts. Nobody can be
 *   asked by link, so staff call the real owner and record their OK.
 */
export function ownerOkDue(b: { stage: TripStage; isHouse: boolean; startsAt: Date }, now: Date): boolean {
  const untilStart = b.startsAt.getTime() - now.getTime();
  if (untilStart <= 0) return false;
  return b.isHouse ? BOOKED.includes(b.stage) : OWNER_OK_STAGES.includes(b.stage);
}

/** A gap's owner answer as ownerJob reads it. */
function jobFacts(g: TripBoatGapFacts): OwnerJobFacts {
  return { ...g, ownerIsHouse: g.owner.isHouse };
}

/** "The owner didn't answer": a sentence that starts with a hidden owner. */
function sentence(s: string): string {
  return s.startsWith(HIDDEN_OWNER) ? `T${s.slice(1)}` : s;
}

/**
 * The owner's job on a boat, as a row (ownerJob, PORTALS 7.7–7.10). Nothing
 * while an ask's clock runs; then, in Now:
 * - "Harbor Line didn't answer", with Answer for and Call
 * - "Harbor Line can't do KOS-1051", or a late yes that found the date taken,
 *   with Offer another boat (the trip page opens Free boats for the slot)
 * - "Call Harbor Line now" under 3 hours to go, or "Short notice: call Harbor
 *   Line" for an ask due at the cap
 * And "Waiting on Harbor Line's OK" for an owner's boat quoted or booked with
 * no ask out, or "Call Kismet's owner" for a booked KOS fleet boat, whose
 * owner isn't set up (OWNER_NOT_SET_UP), due the not-confirmed window before
 * the start. The Call button shows the owner's phone when the reads gave it
 * (admins only).
 */
function ownerRow(g: TripBoatGapFacts, o: NeedsYouOptions): NeedsYouRow | null {
  const job = ownerJob(jobFacts(g), o.now, o.notConfirmedAlertHours);
  if (job.kind === "NONE" || (job.kind === "WAITING" && !job.shortNotice)) return null;
  const href = `${o.base}/trips/${g.tripId}`;
  const ownerName = ownerShortName(
    ownerNameFor(g.owner.name, g.owner.isHouse, o.seesOwners ?? true),
    g.owner.isHouse
  );
  const where = `${g.tripRef} · ${g.boatName} · ${dayLabel(g.startsAt, g.timezone, o.now)}`;
  const answer: NeedsYouAction = {
    do: "answer-for-owner",
    label: `Answer for ${ownerName}`,
    tripId: g.tripId,
    tripBoatId: g.tripBoatId,
    stage: g.stage,
    boatName: g.boatName,
    ownerName,
    fleet: g.owner.isHouse,
  };
  const offer = open("Offer another boat", `${href}?offer=${g.tripBoatId}`);
  const call = g.owner.isHouse || o.base !== "/admin" ? null : g.owner.phone;
  const base = { href, assignee: g.assignee, tripId: g.tripId };
  switch (job.kind) {
    case "NO_ANSWER":
      return row("OWNER_NO_ANSWER", g.tripBoatId, {
        ...base,
        title: sentence(`${ownerName} didn't answer`),
        detail: where,
        at: job.dueAt,
        deadline: false,
        action: answer,
        call,
      });
    case "DECLINED": {
      const why = declineWords(job.reason);
      return row("OWNER_DECLINED", g.tripBoatId, {
        ...base,
        title: sentence(`${ownerName} can't do ${g.tripRef}`),
        detail: [
          g.boatName,
          dayLabel(g.startsAt, g.timezone, o.now),
          why ? why.charAt(0).toUpperCase() + why.slice(1) : null,
        ]
          .filter(Boolean)
          .join(" · "),
        at: job.at,
        action: offer,
        escalated: o.now.getTime() >= declineEscalatesAt(job.at, o.timezone).getTime(),
      });
    }
    case "DATE_TAKEN":
      return row("OWNER_DATE_TAKEN", g.tripBoatId, {
        ...base,
        title: sentence(`${ownerName} said yes too late`),
        detail: `${where} · the date was taken`,
        at: job.at,
        action: offer,
      });
    case "WAITING":
    case "CALL":
      return row("OWNER_CALL", g.tripBoatId, {
        ...base,
        title: job.kind === "CALL" ? `Call ${ownerName} now` : `Short notice: call ${ownerName}`,
        detail: `${g.tripRef} · ${g.boatName} · trip at ${dayTime(g.startsAt, g.timezone, o.now)}`,
        at: job.dueAt,
        deadline: job.kind === "WAITING",
        action: answer,
        call,
      });
    case "ANSWER":
      return row("OWNER_OK", g.tripBoatId, {
        ...base,
        title: g.owner.isHouse ? `Call ${g.boatName}'s owner` : sentence(`Waiting on ${ownerName}'s OK`),
        detail: g.owner.isHouse ? `${where} · owner not set up` : where,
        at: job.dueAt,
        action: g.owner.isHouse ? { ...answer, label: "Record their OK" } : answer,
        call,
      });
  }
}

/**
 * A boat's missing OK and captain, as rows:
 * - The owner's job (ownerRow).
 * - A captain: on booked trips within 7 days, due a day before the start.
 */
function gapRows(g: TripBoatGapFacts, o: NeedsYouOptions): NeedsYouRow[] {
  if (g.startsAt.getTime() <= o.now.getTime()) return [];
  const href = `${o.base}/trips/${g.tripId}`;
  const out: NeedsYouRow[] = [];
  const untilStart = g.startsAt.getTime() - o.now.getTime();
  const owner = ownerRow(g, o);
  if (owner) out.push(owner);
  if (!g.hasCaptain && BOOKED.includes(g.stage) && untilStart <= CAPTAIN_WINDOW_DAYS * DAY_MS) {
    out.push(
      row("NO_CAPTAIN", g.tripBoatId, {
        title: "No captain",
        detail: `${g.tripRef} · ${g.boatName} · ${dayTime(g.startsAt, g.timezone, o.now)}`,
        href,
        at: new Date(g.startsAt.getTime() - CAPTAIN_DUE_HOURS * HOUR_MS),
        assignee: g.assignee,
        action: {
          do: "assign-captain",
          label: "Assign a captain",
          tripId: g.tripId,
          tripBoatId: g.tripBoatId,
          boatName: g.boatName,
        },
        tripId: g.tripId,
      })
    );
  }
  return out;
}

/** Due by the end of the payout day (payout-date.ts, as Money and the daily run), so it's Today's that day. */
function zelleRow(z: ZelleDueFacts, o: NeedsYouOptions): NeedsYouRow {
  const href = `/admin/directory/owners/${z.owner.accountId}`;
  return row("ZELLE_DUE", z.tripBoatId, {
    title: `Pay ${z.owner.name} ${formatCents(z.amountCents)} by Zelle`,
    detail: `${z.tripRef} ended ${endedWhen(z.endsAt, z.timezone, o.now)}${z.owner.approved || !z.owner.zelleContact ? "" : " · approve their Zelle first"}`,
    href,
    at: startOfLocalDay(addDays(payoutDay(z.endsAt, z.timezone), 1), z.timezone),
    assignee: null,
    action:
      z.owner.zelleContact && !z.owner.approved
        ? open("Approve their Zelle", href)
        : {
            do: "mark-sent",
            label: "Mark sent",
            ownerAccountId: z.owner.accountId,
            ownerName: z.owner.name,
            tripBoatId: z.tripBoatId,
            tripRef: z.tripRef,
            boatName: z.boatName,
            amountCents: z.amountCents,
            zelleContact: z.owner.zelleContact,
          },
    tripId: z.tripId,
  });
}

/** Released by the end of the payout day, so the next run sends it; a bank still to approve opens the owner. */
function releaseRow(r: ReleaseDueFacts, o: NeedsYouOptions): NeedsYouRow {
  const href = `/admin/directory/owners/${r.owner.accountId}`;
  return row("PAY_TO_RELEASE", r.tripBoatId, {
    title: `Release ${r.owner.name}'s ${formatCents(r.amountCents)}`,
    detail: `${r.tripRef} ended ${endedWhen(r.endsAt, r.timezone, o.now)}${r.owner.approved ? "" : " · approve their bank first"}`,
    href,
    at: startOfLocalDay(addDays(payoutDay(r.endsAt, r.timezone), 1), r.timezone),
    assignee: null,
    action: r.owner.approved
      ? {
          do: "release",
          label: "Release",
          tripBoatId: r.tripBoatId,
          ownerName: r.owner.name,
          tripRef: r.tripRef,
          boatName: r.boatName,
          amountCents: r.amountCents,
          bankLast4: r.owner.bankLast4,
        }
      : open("Approve their bank", href),
    tripId: r.tripId,
  });
}

/** A new or changed Zelle or bank: Approve is on the owner face, after a call. */
function approvalRow(a: PayoutApprovalFacts): NeedsYouRow {
  const href = `/admin/directory/owners/${a.ownerAccountId}`;
  return row("PAYOUT_APPROVAL", a.ownerAccountId, {
    title: `Approve ${a.ownerName}'s payout details`,
    detail: a.waiting.join(" · "),
    href,
    at: a.since,
    assignee: null,
    action: open("Check and approve", href),
  });
}

function payoutFailedRow(p: PayoutFailedFacts): NeedsYouRow {
  const href = `/admin/directory/owners/${p.ownerAccountId}`;
  return row("PAYOUT_FAILED", `${p.ownerAccountId}:${p.tripId}:${p.boatName}`, {
    title: `Payout to ${p.ownerName} failed`,
    detail: [p.tripRef, p.boatName, p.reason].filter(Boolean).join(" · "),
    href,
    at: p.at,
    assignee: null,
    action: open("Open owner", href),
    tripId: p.tripId,
  });
}

/** The last covered day is a day on the boat's clock: "ends Mar 31", "ends today" on it, expired only once it's over. */
function insuranceRow(b: InsuranceFacts, o: NeedsYouOptions): NeedsYouRow {
  const href = `/admin/boats/${b.boatId}`;
  const expired = b.expiresAt.getTime() <= o.now.getTime();
  const today = localDate(b.expiresAt, b.timezone) === localDate(o.now, b.timezone);
  return row("INSURANCE_EXPIRING", b.boatId, {
    title: expired
      ? `${b.boatName}'s insurance expired`
      : `${b.boatName}'s insurance ends ${today ? "today" : formatInTimeZone(b.expiresAt, b.timezone, "MMM d")}`,
    detail: null,
    href,
    at: b.expiresAt,
    assignee: null,
    action: open(`Open ${b.boatName}`, href),
  });
}

/**
 * A failed message opens what it was about: its trip, lead, owner or guest.
 * One about none of them (a team alert, a staff sign-in email) isn't a row:
 * nothing shows the message itself yet, and Automations lists job runs, not
 * messages.
 */
function messageRow(m: FailedMessageFacts, o: NeedsYouOptions): NeedsYouRow | null {
  const target = m.tripId
    ? { href: `${o.base}/trips/${m.tripId}`, label: `Open ${m.tripRef ?? "the trip"}` }
    : m.inquiryId
      ? { href: `/admin/trips/leads/${m.inquiryId}`, label: "Open the lead" }
      : m.ownerAccountId
        ? { href: `/admin/directory/owners/${m.ownerAccountId}`, label: "Open owner" }
        : m.customerId
          ? { href: `/admin/directory/${m.customerId}`, label: "Open the person" }
          : null;
  if (!target) return null;
  return row("MESSAGE_FAILED", m.messageId, {
    title: `${m.channel === "SMS" ? "Text" : "Email"} to ${m.toName} failed`,
    detail: [m.subject ?? templateWords(m.template), m.tripRef].filter(Boolean).join(" · "),
    href: target.href,
    at: m.at,
    assignee: null,
    action: open(target.label, target.href),
    tripId: m.tripId,
  });
}

function stripeEventRow(e: FailedStripeEventFacts): NeedsYouRow {
  const href = `https://dashboard.stripe.com/${e.livemode ? "" : "test/"}events/${e.eventId}`;
  return row("STRIPE_EVENT_FAILED", e.eventId, {
    title: "A Stripe event didn't go through",
    detail: `${stripeEventWords(e.type)} · ${tries(e.attempts)}`,
    href,
    at: e.receivedAt,
    assignee: null,
    action: { do: "open", label: "Open in Stripe", href, external: true },
  });
}

/** Named as Settings > Automations names the job and its steps (job-words.ts), which its button opens. */
function jobRow(j: FailedJobFacts, o: NeedsYouOptions): NeedsYouRow {
  const href = "/admin/settings/automations";
  const steps =
    j.failedSteps.length > 0 ? j.failedSteps.map(stepLabel).join(", ") : "It didn't finish";
  return row("JOB_FAILED", j.runId, {
    title: `${jobTitle(j.job)} had a problem`,
    detail: `${steps} · ${dayTime(j.startedAt, o.timezone, o.now)}`,
    href,
    at: j.startedAt,
    assignee: null,
    action: open("Open Automations", href),
  });
}

/** "Owner payouts didn't run", from its last run; it opens Automations, as a failed run's row does. */
function lateJobRow(j: LateJobFacts, o: NeedsYouOptions): NeedsYouRow {
  const href = "/admin/settings/automations";
  const schedule = jobSchedule(j.job);
  return row("JOB_LATE", j.job, {
    title: `${jobTitle(j.job)} didn't run`,
    detail: [
      `Last ran ${dayTime(j.lastStartedAt, o.timezone, o.now)}`,
      schedule ? `due ${schedule.toLowerCase()}` : null,
    ]
      .filter(Boolean)
      .join(" · "),
    href,
    at: j.lateAt,
    assignee: null,
    action: open("Open Automations", href),
  });
}

/** The rows about a boat's missing OK or captain (gapRows). */
const GAP_TYPES: readonly NeedsYouType[] = [
  "OWNER_OK",
  "OWNER_NO_ANSWER",
  "OWNER_DECLINED",
  "OWNER_DATE_TAKEN",
  "OWNER_CALL",
  "NO_CAPTAIN",
];

/**
 * Every row, from the facts. One row per job: a trip's "not confirmed" is
 * dropped when its missing OK or captain has its own row.
 */
export function buildNeedsYouRows(f: NeedsYouFacts, o: NeedsYouOptions): NeedsYouRow[] {
  const rows: NeedsYouRow[] = [
    ...f.leads.map((l) => leadRow(l, o)),
    ...f.leadTexts.map((t) => leadTextRow(t, o)),
    ...f.requests.map((r) => requestRow(r, o)),
    ...f.gaps.flatMap((g) => gapRows(g, o)),
    ...f.trips.flatMap((t) => tripFlagRows(t, o)),
    ...f.zelle.map((z) => zelleRow(z, o)),
    ...f.releases.map((r) => releaseRow(r, o)),
    ...f.approvals.map(approvalRow),
    ...f.payoutsFailed.map(payoutFailedRow),
    ...f.insurance.map((b) => insuranceRow(b, o)),
    ...f.messages.flatMap((m) => messageRow(m, o) ?? []),
    ...f.stripeEvents.map(stripeEventRow),
    ...f.jobs.map((j) => jobRow(j, o)),
    ...f.lateJobs.map((j) => lateJobRow(j, o)),
  ];
  const gapTrips = new Set(rows.filter((r) => GAP_TYPES.includes(r.type)).map((r) => r.tripId));
  const seen = new Set<string>();
  return rows
    .filter((r) => !(r.type === "NOT_CONFIRMED_SOON" && gapTrips.has(r.tripId)))
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .sort(byWhen);
}

// ── Grouping and who sees what ──────────────────────────────────────────────

function byWhen(a: NeedsYouRow, b: NeedsYouRow): number {
  return a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id);
}

/** Now: always-now kinds, and anything past its moment. Today: due within a day. Else This week. */
export function needsYouGroup(r: Pick<NeedsYouRow, "type" | "at">, now: Date): NeedsYouGroup {
  const left = r.at.getTime() - now.getTime();
  if (NEEDS_YOU_TYPES[r.type].alwaysNow || left <= 0) return "now";
  return left <= TODAY_MS ? "today" : "week";
}

export interface NeedsYouGroupView {
  group: NeedsYouGroup;
  label: string;
  /** Soonest first. */
  rows: NeedsYouRow[];
}

/** The groups that have rows, in order. */
export function groupNeedsYou(rows: readonly NeedsYouRow[], now: Date): NeedsYouGroupView[] {
  const by = new Map<NeedsYouGroup, NeedsYouRow[]>();
  for (const r of [...rows].sort(byWhen)) {
    const g = needsYouGroup(r, now);
    by.set(g, [...(by.get(g) ?? []), r]);
  }
  return GROUP_ORDER.flatMap((group) => {
    const list = by.get(group);
    if (!list || list.length === 0) return [];
    return [{ group, label: NEEDS_YOU_GROUP_LABELS[group], rows: list }];
  });
}

export type NeedsYouScope = "mine" | "everyone";

/**
 * The rows a broker gets: jobs on their own trips and leads whose one button
 * they can press themselves (a reply, a nudge before the quote ends, the pay
 * link for a balance that's late). Owners, captains, payments and the
 * system are the team's.
 */
export const BROKER_TYPES: readonly NeedsYouType[] = [
  "LEAD_REPLY",
  "REQUEST_REPLY",
  "GUEST_TEXT",
  "HOLD_EXPIRING",
  "BALANCE_OVERDUE",
];

/**
 * A broker's rows: only those assigned to them, of a BROKER_TYPES kind, and
 * never an owner's phone (brokers don't get owner contacts; PORTALS 9). The
 * door's last word, whatever the reads gave it.
 */
export function forBroker(rows: readonly NeedsYouRow[], brokerUserId: string): NeedsYouRow[] {
  return rows
    .filter((r) => r.assignee?.userId === brokerUserId && BROKER_TYPES.includes(r.type))
    .map((r) => (r.call === null ? r : { ...r, call: null }));
}

/** The jobs only a super admin does: refunds (payment:refund) and owner payouts (payout:manage). */
const SUPER_ADMIN_JOBS: Partial<Record<NeedsYouType, "refund" | "payOut">> = {
  REFUND_DUE: "refund",
  REFUND_NEEDS_REVIEW: "refund",
  ZELLE_DUE: "payOut",
  PAY_TO_RELEASE: "payOut",
  PAYOUT_APPROVAL: "payOut",
  PAYOUT_FAILED: "payOut",
};

/**
 * The rows the viewer can't settle (a refund, an owner payout) stay on the
 * list, waiting for a super admin, with no button for a job that isn't
 * theirs.
 */
export function waitingForSuperAdmin(
  rows: readonly NeedsYouRow[],
  may: { refund: boolean; payOut: boolean }
): NeedsYouRow[] {
  return rows.map((r) => {
    const job = SUPER_ADMIN_JOBS[r.type];
    return job && !may[job]
      ? { ...r, action: { do: "wait", label: "Waiting for a super admin" } }
      : r;
  });
}

/**
 * Mine: the rows assigned to the viewer, and those gone to all admins
 * (`escalated`; a broker's rows were cut to their own by forBroker first).
 * Everyone: all of them.
 */
export function forViewer(
  rows: readonly NeedsYouRow[],
  scope: NeedsYouScope,
  viewerUserId: string
): NeedsYouRow[] {
  return scope === "mine"
    ? rows.filter((r) => r.escalated || r.assignee?.userId === viewerUserId)
    : [...rows];
}

/** The bell's badge: how many rows are in Now and Today, and whether any is in Now (red). */
export function bellBadge(
  rows: readonly NeedsYouRow[],
  now: Date
): { count: number; urgent: boolean } {
  let count = 0;
  let urgent = false;
  for (const r of rows) {
    const g = needsYouGroup(r, now);
    if (g === "week") continue;
    count += 1;
    if (g === "now") urgent = true;
  }
  return { count, urgent };
}

/**
 * "Waiting on owners" (PORTALS 7.10): trips with an owner's boat
 * still waiting on the owner's answer (awaitsOwner: asked, overdue, or never
 * asked), one per trip, as Trips' Waiting on Owner lists them. From the facts,
 * since a running ask has no row.
 */
export function waitingOnOwners(
  gaps: readonly TripBoatGapFacts[],
  o: Pick<NeedsYouOptions, "now" | "notConfirmedAlertHours">
): number {
  return new Set(
    gaps
      .filter((g) =>
        awaitsOwner(ownerJob(jobFacts(g), o.now, o.notConfirmedAlertHours), g.owner.isHouse)
      )
      .map((g) => g.tripId)
  ).size;
}
