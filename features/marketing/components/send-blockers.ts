import { emptyAudienceProblem, pendingProblem } from "@/features/marketing/domain/campaign-rules";
import type { CampaignFields } from "@/features/marketing/marketing.types";

/**
 * What stops a campaign going out, as the Send dialog lists it, each with
 * how it's fixed right there: a field to jump to, Sync, or the mailing
 * address typed in (by whoever may change settings; anyone else is told who
 * can). The content rules are campaign-rules.ts's `campaignProblem`, which
 * the send flow checks again, in its order and words (a test holds them
 * together); the sync and empty-list lines are its `pendingProblem` and
 * `emptyAudienceProblem`, word for word. Pure.
 */

/** The editor's inputs, by id: where a blocker's fix takes the cursor. */
export type CampaignFieldId =
  | "campaign-name"
  | "subject"
  | "preview"
  | "audience"
  | "heading"
  | "body"
  | "button-label"
  | "button-url";

export type SendBlocker =
  /** No mailing address: typed in right there when `canFix`, else who adds it. */
  | { kind: "address"; message: string; canFix: boolean }
  /**
   * Something to write or pick: the fix jumps to that field. A refused save
   * that names no field with an input (the image) has none.
   */
  | { kind: "field"; message: string; field: CampaignFieldId | null; fix: string }
  /** Unsubscribes still on their way to the email service: the fix is Sync, right there. */
  | { kind: "sync"; message: string };

/** What someone who can't change settings is told about a missing mailing address. */
export const NEEDS_SUPER_ADMIN = "A super admin needs to add the mailing address.";

/** The save the server refused (a link that isn't https), as the editor holds it. */
export interface RefusedSave {
  error: string;
  fieldErrors: Record<string, string[]> | null;
}

/** The draft's fields (campaignDraftSchema's keys) and the inputs that hold them. */
const FIELD_INPUTS: Record<keyof CampaignFields, CampaignFieldId | null> = {
  name: "campaign-name",
  subject: "subject",
  previewText: "preview",
  audience: "audience",
  heading: "heading",
  body: "body",
  imageUrl: null,
  buttonLabel: "button-label",
  buttonUrl: "button-url",
};

/** The input for a field the server named, or null (the image has no input to jump to). */
export function inputFor(field: string): CampaignFieldId | null {
  return Object.hasOwn(FIELD_INPUTS, field) ? FIELD_INPUTS[field as keyof CampaignFields] : null;
}

/** The first field a refused save names that has an input, or null. */
export function refusedInput(refused: RefusedSave): CampaignFieldId | null {
  for (const key of Object.keys(refused.fieldErrors ?? {})) {
    const id = inputFor(key);
    if (id) return id;
  }
  return null;
}

export function sendBlockers(input: {
  fields: Pick<CampaignFields, "subject" | "heading" | "body" | "buttonLabel" | "buttonUrl">;
  mailingAddress: string | null;
  /** May this person change the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  pendingUnsubscribes: number;
  /** Who the picked list reaches. */
  recipients: number;
  /** Off the live site: only test addresses (…@resend.dev) get campaigns, and only they count. */
  testAddressesOnly?: boolean;
  /** The last save, when the server refused it: what's saved isn't what's on screen. */
  refused: RefusedSave | null;
}): SendBlocker[] {
  const { fields: f } = input;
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
  const field = (message: string, id: CampaignFieldId | null, fix: string) =>
    out.push({ kind: "field", message, field: id, fix });
  if (!f.subject.trim()) field("Add a subject line.", "subject", "Add subject");
  if (!f.body.trim() && !f.heading.trim()) field("Write the email first.", "body", "Write it");
  if (f.buttonLabel?.trim() && !f.buttonUrl?.trim()) {
    field("The button needs a link.", "button-url", "Add link");
  }
  if (f.buttonUrl?.trim() && !f.buttonLabel?.trim()) {
    field("The button needs a label.", "button-label", "Add label");
  }
  if (input.refused) {
    field(`Not saved: ${input.refused.error}`, refusedInput(input.refused), "Fix it");
  }
  const pending = pendingProblem(input.pendingUnsubscribes);
  if (pending) out.push({ kind: "sync", message: pending });
  if (input.recipients === 0) {
    field(emptyAudienceProblem(input.testAddressesOnly ?? false), "audience", "Pick a list");
  }
  return out;
}
