import {
  offerForEmail,
  offerSendProblem,
  offerTextProblem,
} from "@/features/marketing/domain/campaign-offer";
import {
  ADDRESS_MISSING,
  campaignGap,
  emptyAudienceProblem,
  hasNothingToPress,
  NOT_SYNCED,
  NOTHING_TO_PRESS,
  pendingProblem,
} from "@/features/marketing/domain/campaign-rules";
import { textProblem, TEXTS_NOT_SET_UP } from "@/features/marketing/domain/campaign-text";
import { NOT_A_DRAFT } from "@/features/marketing/domain/campaign-words";
import type { CampaignFields, CampaignOffer } from "@/features/marketing/marketing.types";
import { likelyAt, whenProblems, type CampaignWhen } from "./campaign-when";
import { MAILING_LIST_PATH } from "./suite/suite-words";

/**
 * What stops a campaign going out, each with how it's fixed right there: a field to jump to, Sync,
 * or the mailing address typed in (by whoever may change settings; anyone else is told who can).
 * The draft's page names them at its panels' titles and lists the blanks in the bar, whose
 * Review and send goes to the first. Each one's sentence is said once: under its field, or in the
 * amber block (`pageStops`). The content rules are campaign-rules.ts's `campaignProblem`, which
 * the send flow checks again, in its order and words (a test holds them together); the sync,
 * empty-audience and offer lines are `pendingProblem` (or `NOT_SYNCED`), `emptyAudienceProblem`
 * and `offerSendProblem`, word for word. Pure.
 */

/** The parts of a draft that can stop it, in the page's order. Details holds the first two. */
const CAMPAIGN_SECTIONS = ["AUDIENCE", "OFFER", "CONTENT", "SMS", "SCHEDULE"] as const;
type CampaignSection = (typeof CAMPAIGN_SECTIONS)[number];

/** The draft's inputs, by id: where a blocker's fix takes the cursor. */
export type CampaignFieldId =
  | "campaign-name"
  | "subject"
  | "preview"
  | "audience"
  | "offer"
  | "image"
  | "heading"
  | "body"
  | "button-label"
  | "button-url"
  | "sms-message"
  | "send-day"
  | "send-time";

/** What a field's blocker is called: a blank by its name ("subject line"), else what's wrong ("Offer unavailable"). */
export interface BlockerName {
  what: string;
  missing: boolean;
}

export type SendBlocker =
  /** No mailing address: typed in right there when `canFix`, else who adds it. */
  | { kind: "address"; message: string; canFix: boolean }
  /**
   * Something to write or pick: the fix jumps to that field, in its section. A save refused for
   * something no field can put right has none.
   */
  | ({
      kind: "field";
      message: string;
      /** Null for the campaign's name, which is in no section. */
      section: CampaignSection | null;
      field: CampaignFieldId | null;
      /** The page that fixes it, when nothing on this one can. */
      href?: string;
    } & BlockerName)
  /** People who still have to come off the email service's list: the fix is Sync, right there. */
  | { kind: "sync"; message: string }
  /** Sent or scheduled meanwhile, by someone else or in another tab: nothing here saves any more. */
  | { kind: "gone"; message: string };

/** What someone who can't change settings is told about a missing mailing address. */
export const NEEDS_SUPER_ADMIN = "A super admin needs to add the mailing address.";

/** The save the server refused (a link that isn't https), as the editor holds it. */
interface RefusedSave {
  error: string;
  fieldErrors: Record<string, string[]> | null;
}

/** The draft's fields (campaignDraftSchema's keys), the inputs that hold them and their sections. */
const FIELD_INPUTS: Record<
  keyof CampaignFields,
  { id: CampaignFieldId; section: CampaignSection | null }
> = {
  name: { id: "campaign-name", section: null },
  audience: { id: "audience", section: "AUDIENCE" },
  offerId: { id: "offer", section: "OFFER" },
  subject: { id: "subject", section: "CONTENT" },
  previewText: { id: "preview", section: "CONTENT" },
  imageUrl: { id: "image", section: "CONTENT" },
  heading: { id: "heading", section: "CONTENT" },
  body: { id: "body", section: "CONTENT" },
  buttonLabel: { id: "button-label", section: "CONTENT" },
  buttonUrl: { id: "button-url", section: "CONTENT" },
  textBody: { id: "sms-message", section: "SMS" },
};

/** Of a refused save: each field it names that the editor has, and what it says of it. */
function refusedFields(refused: RefusedSave) {
  return Object.entries(refused.fieldErrors ?? {}).flatMap(([key, [message]]) =>
    Object.hasOwn(FIELD_INPUTS, key)
      ? [{ ...FIELD_INPUTS[key as keyof CampaignFields], message }]
      : []
  );
}

/** The input to take the cursor to after a refused save, or null when no field can fix it. */
export function refusedInput(refused: RefusedSave): CampaignFieldId | null {
  return refusedFields(refused)[0]?.id ?? null;
}

const NOT_SAVED = "Not saved";

/** What's still blank in the email itself, a campaign's or the welcome email's. */
export function contentBlockers(
  f: Pick<
    CampaignFields,
    "subject" | "previewText" | "heading" | "body" | "buttonLabel" | "buttonUrl" | "offerId"
  >
): SendBlocker[] {
  const out: SendBlocker[] = [];
  const blank = (key: keyof CampaignFields, what: string, message: string) => {
    const { id, section } = FIELD_INPUTS[key];
    out.push({ kind: "field", message, section, field: id, what, missing: true });
  };
  if (!f.subject.trim()) blank("subject", "subject line", "Enter a subject line.");
  const unwritten = !f.body.trim() && !f.heading.trim();
  if (unwritten) blank("body", "headline or body", "Enter a headline or body.");
  const gap = campaignGap(f);
  if (gap) blank(gap.field, "template details", gap.message);
  if (f.buttonLabel?.trim() && !f.buttonUrl?.trim()) {
    blank("buttonUrl", "button link", "Enter a button link.");
  }
  if (f.buttonUrl?.trim() && !f.buttonLabel?.trim()) {
    blank("buttonLabel", "button text", "Enter button text.");
  }
  if (!unwritten && hasNothingToPress(f)) blank("buttonLabel", "offer or button", NOTHING_TO_PRESS);
  return out;
}

export function sendBlockers(input: {
  fields: Parameters<typeof contentBlockers>[0] & Pick<CampaignFields, "textBody">;
  /** The offer picked for it. */
  offer: CampaignOffer | null;
  /** How many phones its text reaches. */
  textRecipients: number;
  /** Texts can go out (offerTextsAvailable). */
  smsConnected: boolean;
  when: CampaignWhen;
  now: Date;
  mailingAddress: string | null;
  /** May this person change the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  pendingRemovals: number;
  /** Who the picked audience reaches. */
  recipients: number;
  /** Resend has nobody in the audience, and no sync runs before it goes. */
  unsynced?: boolean;
  /** Whether any other audience has someone in it. */
  elsewhere: boolean;
  /** Off the live site: only test addresses (…@resend.dev) get campaigns, and only they count. */
  testAddressesOnly?: boolean;
  /** The last save, when the server refused it: what's saved isn't what's on screen. */
  refused: RefusedSave | null;
}): SendBlocker[] {
  const { refused, now } = input;
  if (refused?.error === NOT_A_DRAFT) {
    return [{ kind: "gone", message: `${NOT_A_DRAFT} Your latest changes weren't included.` }];
  }
  const out: SendBlocker[] = [];
  if (!input.mailingAddress?.trim()) {
    out.push({
      kind: "address",
      canFix: input.canEditAddress,
      message: input.canEditAddress ? ADDRESS_MISSING : NEEDS_SUPER_ADMIN,
    });
  }
  out.push(...contentBlockers(input.fields));
  const wrong = (
    at: { id: CampaignFieldId | null; section: CampaignSection | null },
    what: string,
    message: string,
    href?: string
  ) => {
    const { id: field, section } = at;
    out.push({ kind: "field", message, section, field, what, missing: false, href });
  };
  if (refused) {
    const at = refusedFields(refused)[0] ?? { id: null, section: null };
    wrong(at, NOT_SAVED, `${NOT_SAVED}: ${refused.error}`);
  }
  const pending =
    pendingProblem(input.pendingRemovals) ??
    (input.recipients > 0 && input.unsynced ? NOT_SYNCED : null);
  if (pending) out.push({ kind: "sync", message: pending });
  if (input.recipients === 0) {
    const message = emptyAudienceProblem(input.testAddressesOnly ?? false);
    const href = input.elsewhere ? undefined : MAILING_LIST_PATH;
    wrong(FIELD_INPUTS.audience, "No recipients", message, href);
  }
  const goes = likelyAt(input.when, now);
  const offer = input.offer && offerSendProblem(input.offer, goes);
  if (offer) wrong(FIELD_INPUTS.offerId, "Offer unavailable", offer);
  if (input.fields.textBody.trim()) {
    const text = input.smsConnected
      ? (textProblem(input.fields.textBody, input.offer && offerForEmail(input.offer, now)) ??
        (input.offer && !offer && input.textRecipients > 0
          ? offerTextProblem(input.offer, goes)
          : null))
      : `${TEXTS_NOT_SET_UP} Remove the SMS.`;
    if (text) wrong(FIELD_INPUTS.textBody, "SMS not ready", text);
  }
  for (const problem of whenProblems(input.when, now)) {
    out.push({ kind: "field", section: "SCHEDULE", ...problem });
  }
  return out;
}

/** What a section still needs, beside its title: "Missing subject line". Null once it's complete. */
export function sectionProblem(blockers: SendBlocker[], section: CampaignSection): string | null {
  const first = blockers.find((b) => b.kind === "field" && b.section === section);
  if (first?.kind !== "field") return null;
  return first.missing ? `Missing ${first.what}` : first.what;
}

/**
 * What each input says under it, by id: what the server said of it when it refused the last save
 * and, once Review and send has `asked`, the first thing wrong with it. One the amber block speaks
 * for says nothing more.
 */
export function inputProblems(
  blockers: SendBlocker[],
  refused: RefusedSave | null,
  asked: boolean
): Partial<Record<CampaignFieldId, string>> {
  const said: Partial<Record<CampaignFieldId, string>> = {};
  if (refused) for (const { id, message } of refusedFields(refused)) said[id] ??= message;
  if (asked) {
    for (const b of blockers) if (b.kind === "field" && b.field) said[b.field] ??= b.message;
  }
  for (const b of pageStops(blockers)) if (b.kind === "field" && b.field) delete said[b.field];
  return said;
}

/**
 * The ones for the amber block at the top: what stops a campaign whose sections are all filled in,
 * or that no section can fix (an offer that ended, the mailing address, people to take off).
 */
export function pageStops(blockers: SendBlocker[]): SendBlocker[] {
  return blockers.filter(
    (b) => b.kind !== "field" || b.section === null || b.section === "OFFER" || b.href
  );
}

/** The sections in order, then what's outside them. */
function inOrder(blockers: SendBlocker[]): SendBlocker[] {
  const rank = (b: SendBlocker) => {
    if (b.kind === "field") return b.section === null ? -1 : CAMPAIGN_SECTIONS.indexOf(b.section);
    return CAMPAIGN_SECTIONS.length;
  };
  return [...blockers].sort((a, b) => rank(a) - rank(b));
}

/** Where Review and send goes while something stops it. Null: it's ready to review. */
export function nextBlocker(blockers: SendBlocker[]): SendBlocker | null {
  return inOrder(blockers)[0] ?? null;
}

/**
 * How far the draft is, in the bar: "All sections complete", or the blanks, "Missing: subject line,
 * send time". Null when nothing is blank and something is wrong, which the page says where it is.
 */
export function progressWords(blockers: SendBlocker[]): string | null {
  if (blockers.length === 0) return "All sections complete";
  const missing = inOrder(blockers).flatMap((b) => {
    if (b.kind === "address") return ["mailing address"];
    return b.kind === "field" && b.missing ? [b.what] : [];
  });
  return missing.length > 0 ? `Missing: ${missing.join(", ")}` : null;
}

/** The button that fixes one, where it has a button. */
export function fixWords(b: Extract<SendBlocker, { kind: "field" | "gone" }>): string {
  if (b.kind === "gone") return "View campaign";
  if (b.href) return "Add contacts";
  if (b.field === null) return "Reload page";
  if (b.section === "OFFER") return "Change offer";
  return b.section === "SCHEDULE" ? "Change schedule" : "Edit campaign";
}
