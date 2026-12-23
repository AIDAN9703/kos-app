import { offerSendProblem } from "@/features/marketing/domain/campaign-offer";
import {
  campaignGap,
  emptyAudienceProblem,
  hasNothingToPress,
  NOTHING_TO_PRESS,
  pendingProblem,
} from "@/features/marketing/domain/campaign-rules";
import { NOT_A_DRAFT } from "@/features/marketing/domain/campaign-words";
import type { CampaignFields, CampaignOffer } from "@/features/marketing/marketing.types";
import { likelyAt, whenProblem, type CampaignWhen } from "./campaign-when";
import { MAILING_LIST_PATH } from "./suite/suite-words";

/**
 * What stops a campaign going out, each with how it's fixed right there: a field to jump to, Sync,
 * or the mailing address typed in (by whoever may change settings; anyone else is told who can).
 * The draft's page shows them on its four steps and the bar's gold button names the first. The
 * content rules are campaign-rules.ts's `campaignProblem`, which the send flow checks again, in
 * its order and words (a test holds them together); the sync, empty-list and offer lines are
 * `pendingProblem`, `emptyAudienceProblem` and `offerSendProblem`, word for word. Pure.
 */

/** The four steps of a draft, in order. */
export const CAMPAIGN_STEPS = ["WHO", "OFFER", "EMAIL", "WHEN"] as const;
export type CampaignStep = (typeof CAMPAIGN_STEPS)[number];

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
  | "send-day"
  | "send-time";

export type SendBlocker =
  /** No mailing address: typed in right there when `canFix`, else who adds it. */
  | { kind: "address"; message: string; canFix: boolean }
  /**
   * Something to write or pick: the fix jumps to that field, in its step. A save refused for
   * something no field can put right has none.
   */
  | {
      kind: "field";
      message: string;
      /** Null for the campaign's name, which is in no step. */
      step: CampaignStep | null;
      field: CampaignFieldId | null;
      /** "add a subject": the gold button reads "Next: add a subject". */
      fix: string;
      /** The page that fixes it, when nothing on this one can. */
      href?: string;
    }
  /** People who still have to come off the email service's list: the fix is Sync, right there. */
  | { kind: "sync"; message: string }
  /** Sent or scheduled meanwhile, by someone else or in another tab: nothing here saves any more. */
  | { kind: "gone"; message: string };

/** What someone who can't change settings is told about a missing mailing address. */
export const NEEDS_SUPER_ADMIN = "A super admin needs to add the mailing address.";

/** The save the server refused (a link that isn't https), as the editor holds it. */
export interface RefusedSave {
  error: string;
  fieldErrors: Record<string, string[]> | null;
}

/** The draft's fields (campaignDraftSchema's keys), the inputs that hold them and their steps. */
const FIELD_INPUTS: Record<
  keyof CampaignFields,
  { id: CampaignFieldId; step: CampaignStep | null }
> = {
  name: { id: "campaign-name", step: null },
  audience: { id: "audience", step: "WHO" },
  offerId: { id: "offer", step: "OFFER" },
  subject: { id: "subject", step: "EMAIL" },
  previewText: { id: "preview", step: "EMAIL" },
  imageUrl: { id: "image", step: "EMAIL" },
  heading: { id: "heading", step: "EMAIL" },
  body: { id: "body", step: "EMAIL" },
  buttonLabel: { id: "button-label", step: "EMAIL" },
  buttonUrl: { id: "button-url", step: "EMAIL" },
};

/** Of a refused save: the first field it names that the editor has, or null. */
function refusedAt(refused: RefusedSave) {
  const key = Object.keys(refused.fieldErrors ?? {}).find((k) => Object.hasOwn(FIELD_INPUTS, k));
  return key ? FIELD_INPUTS[key as keyof CampaignFields] : null;
}

/** The input to take the cursor to after a refused save, or null when no field can fix it. */
export function refusedInput(refused: RefusedSave): CampaignFieldId | null {
  return refusedAt(refused)?.id ?? null;
}

export function sendBlockers(input: {
  fields: Pick<
    CampaignFields,
    "subject" | "previewText" | "heading" | "body" | "buttonLabel" | "buttonUrl" | "offerId"
  >;
  /** The offer picked for it. */
  offer: CampaignOffer | null;
  when: CampaignWhen;
  now: Date;
  mailingAddress: string | null;
  /** May this person change the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  pendingRemovals: number;
  /** Who the picked list reaches. */
  recipients: number;
  /** Whether any other list has someone on it. */
  elsewhere: boolean;
  /** Off the live site: only test addresses (…@resend.dev) get campaigns, and only they count. */
  testAddressesOnly?: boolean;
  /** The last save, when the server refused it: what's saved isn't what's on screen. */
  refused: RefusedSave | null;
}): SendBlocker[] {
  const { fields: f, refused, now } = input;
  if (refused?.error === NOT_A_DRAFT) {
    return [{ kind: "gone", message: `${NOT_A_DRAFT} Your last changes here aren't in it.` }];
  }
  const out: SendBlocker[] = [];
  if (!input.mailingAddress?.trim()) {
    out.push({
      kind: "address",
      canFix: input.canEditAddress,
      message: input.canEditAddress
        ? "Add the company's mailing address. Every marketing email has to show one."
        : NEEDS_SUPER_ADMIN,
    });
  }
  const field = (key: keyof CampaignFields, message: string, fix: string) => {
    const { id, step } = FIELD_INPUTS[key];
    out.push({ kind: "field", message, step, field: id, fix });
  };
  if (!f.subject.trim()) field("subject", "Add a subject line.", "add a subject");
  const blank = !f.body.trim() && !f.heading.trim();
  if (blank) field("body", "Write the email first.", "write the email");
  const gap = campaignGap(f);
  if (gap) field(gap.field, gap.message, "fill in the gap");
  if (f.buttonLabel?.trim() && !f.buttonUrl?.trim()) {
    field("buttonUrl", "The button needs a link.", "add the button's link");
  }
  if (f.buttonUrl?.trim() && !f.buttonLabel?.trim()) {
    field("buttonLabel", "The button needs a label.", "add the button's words");
  }
  if (!blank && hasNothingToPress(f)) {
    // The email's step isn't done, but the offers come first on the page, the button right under.
    const fix = "add an offer or a button";
    out.push({ kind: "field", message: NOTHING_TO_PRESS, step: "EMAIL", field: "offer", fix });
  }
  if (refused) {
    const at = refusedAt(refused);
    out.push({
      kind: "field",
      message: `Not saved: ${refused.error}`,
      step: at?.step ?? null,
      field: at?.id ?? null,
      fix: at ? "fix what didn't save" : "reload the page",
    });
  }
  const pending = pendingProblem(input.pendingRemovals);
  if (pending) out.push({ kind: "sync", message: pending });
  if (input.recipients === 0) {
    const message = emptyAudienceProblem(input.testAddressesOnly ?? false);
    if (input.elsewhere) field("audience", message, "pick another list");
    else {
      const fix = { fix: "add people", href: MAILING_LIST_PATH };
      out.push({ kind: "field", message, step: "WHO", field: "audience", ...fix });
    }
  }
  const offer = input.offer && offerSendProblem(input.offer, likelyAt(input.when, now));
  if (offer) field("offerId", offer, "change the offer");
  const when = whenProblem(input.when, now);
  if (when) out.push({ kind: "field", step: "WHEN", ...when });
  return out;
}

/** What a step still needs, as its heading says it; null once it's done. */
export function stepProblem(blockers: SendBlocker[], step: CampaignStep): string | null {
  return blockers.find((b) => b.kind === "field" && b.step === step)?.message ?? null;
}

/**
 * The ones for the orange block at the top: what stops a campaign whose steps are all filled in,
 * or that no step can show (an offer that ended, the mailing address, people to take off).
 */
export function pageStops(blockers: SendBlocker[]): SendBlocker[] {
  return blockers.filter((b) => b.kind !== "field" || b.step === null || b.step === "OFFER");
}

/** The next thing to do: the steps in order, then what's outside them. Null: it's ready to review. */
export function nextBlocker(blockers: SendBlocker[]): SendBlocker | null {
  const rank = (b: SendBlocker) => {
    if (b.kind === "field") return b.step === null ? -1 : CAMPAIGN_STEPS.indexOf(b.step);
    return CAMPAIGN_STEPS.length;
  };
  return blockers.length === 0 ? null : [...blockers].sort((a, b) => rank(a) - rank(b))[0];
}

/** What the gold button says, for what's next; null when this person can't do it. */
export function nextWords(next: SendBlocker | null): string | null {
  switch (next?.kind) {
    case undefined:
      return "Review and send";
    case "field":
      return `Next: ${next.fix}`;
    case "sync":
      return "Next: sync the list";
    case "gone":
      return "See what went out";
    case "address":
      return next.canFix ? "Next: add the mailing address" : null;
  }
}
