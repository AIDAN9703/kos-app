import "server-only";

import type { ZodType, ZodTypeDef } from "zod";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { updatePolicy } from "@/features/app-settings/use-cases";
import { recordConsent } from "@/features/customers/use-cases";
import { greetingName } from "@/shared/domain/contact";
import { staffActor } from "@/shared/lib/auth/actor";
import { InvalidFields, UserFacingError, invalidFieldsFrom } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import {
  cancelScheduledCampaignFlow,
  sendCampaignFlow,
  sendCampaignTestFlow,
} from "./campaigns.flow";
import {
  AUDIENCE_ALL,
  checkImportListName,
  listLabel,
  marketingStatus,
  staffConsentSource,
} from "./domain/lists";
import { cleanEmail } from "./lib/contact-import";
import { MARKETING_FROM, marketingIsProduction } from "./marketing.config";
import type {
  Campaign,
  CampaignAudience,
  CampaignListItem,
  ContactSummary,
  ImportOutcome,
  ImportPreview,
  MarketingContactRow,
  SyncNowResult,
} from "./marketing.types";
import {
  campaignDraftSchema,
  contactListSchema,
  idSchema,
  importBatchSchema,
  mailingAddressSchema,
  previewEmailsSchema,
  sendCampaignSchema,
  syncNowSchema,
  testSendSchema,
} from "./marketing.validation";
import { getCampaign, listCampaigns } from "./queries/campaigns.reads";
import * as contactReads from "./queries/contacts.reads";
import { syncResendSliceFlow } from "./resend-sync.flow";
import * as marketingUseCases from "./use-cases";

/**
 * Marketing (marketing:send, admins): the list, read from and written to
 * `customer` (rule 14.2), imports, campaigns and sending. The Resend webhook
 * has its own door (resend-webhook.data.ts) and the hourly sync is a job.
 */

const assertMarketing = () => assertCan({ marketing: ["send"] });

/** Parsed input, or InvalidFields whose message is the first problem (it shows as a toast). */
function parse<T>(schema: ZodType<T, ZodTypeDef, unknown>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const fields = invalidFieldsFrom(result.error);
  throw new InvalidFields(fields.fieldErrors, result.error.issues[0]?.message ?? fields.message);
}

/** Outside production only test addresses reach Resend, so only they count as waiting. */
const testAddressesOnly = () => !marketingIsProduction();

async function summaryOf(): Promise<ContactSummary> {
  const s = await contactReads.contactSummary(db, testAddressesOnly());
  return {
    total: s.total,
    subscribed: s.subscribed,
    unsubscribed: s.total - s.subscribed,
    pending: s.pending,
    lists: s.lists.map((l) => ({
      source: l.source,
      label: listLabel(l.source),
      subscribed: l.subscribed,
    })),
  };
}

/* ── Overview & contacts ────────────────────────────────────────────── */

export async function getMarketingOverview(): Promise<{
  summary: ContactSummary;
  campaigns: CampaignListItem[];
  mailingAddress: string | null;
  /** The mailing address is a setting: a super admin's to change (settings:edit). */
  canEditAddress: boolean;
  from: string;
}> {
  const me = await assertMarketing();
  const [summary, campaigns, policy] = await Promise.all([
    summaryOf(),
    listCampaigns(db),
    getPolicy(db),
  ]);
  return {
    summary,
    campaigns,
    mailingAddress: policy.mailingAddress,
    canEditAddress: can(me, { settings: ["edit"] }),
    from: MARKETING_FROM,
  };
}

export async function getContactSummary(): Promise<ContactSummary> {
  await assertMarketing();
  return summaryOf();
}

/** The contacts list: customers on the marketing list, with when and how they agreed. */
export async function listMarketingContacts(
  raw: unknown
): Promise<{ contacts: MarketingContactRow[]; totalCount: number }> {
  await assertMarketing();
  const f = parse(contactListSchema, raw);
  const { rows, total } = await contactReads.listContacts(db, {
    text: f.search || undefined,
    source: f.list || undefined,
    filter: f.filter ?? undefined,
    page: f.page,
    pageSize: f.limit,
    testAddressesOnly: testAddressesOnly(),
  });
  return {
    totalCount: total,
    contacts: rows.map((r) => ({
      customerId: r.id,
      email: r.email,
      name: r.name,
      source: r.source,
      status: marketingStatus(r) === "SUBSCRIBED" ? "SUBSCRIBED" : "UNSUBSCRIBED",
      consentAt: r.marketingConsentAt,
      consentHow: r.marketingConsentSource,
      unsubscribedAt: r.marketingUnsubscribedAt,
      synced: r.resendSyncedAt !== null,
      createdAt: r.createdAt,
    })),
  };
}

/** The import preview: of these addresses, who KOS already knows and what they said. */
export async function previewImport(rawEmails: unknown): Promise<ImportPreview> {
  await assertMarketing();
  const emails = [
    ...new Set(
      parse(previewEmailsSchema, rawEmails)
        .map((e) => cleanEmail(e))
        .flatMap((check) => (check.ok ? [check.email] : []))
    ),
  ];
  const preview: ImportPreview = { subscribed: 0, unsubscribed: 0, known: 0 };
  for (const row of await contactReads.marketingStateByEmail(db, emails)) {
    const status = marketingStatus(row);
    if (status === "SUBSCRIBED") preview.subscribed += 1;
    else if (status === "UNSUBSCRIBED") preview.unsubscribed += 1;
    else preview.known += 1;
  }
  return preview;
}

/**
 * One batch of an imported list (the sheet sends a file in batches). The
 * list name, and how and when they agreed, are required: every contact keeps
 * them as its consent record. Addresses are cleaned here again, not trusted.
 */
export async function importContacts(raw: unknown): Promise<ImportOutcome> {
  const user = await assertMarketing();
  const input = parse(importBatchSchema, raw);
  const list = checkImportListName(input.list);
  if (!list.ok) throw new UserFacingError(list.message);
  let invalid = 0;
  const contacts = input.contacts.flatMap((c) => {
    const check = cleanEmail(c.email);
    if (!check.ok) {
      invalid += 1;
      return [];
    }
    const part = (v: string | null | undefined) => (v?.trim() ? v.trim().slice(0, 80) : null);
    return [{ email: check.email, firstName: part(c.firstName), lastName: part(c.lastName) }];
  });
  const outcome = await runUseCase(
    marketingUseCases.importContacts,
    { list: list.name, how: input.how, when: input.when, contacts },
    staffActor(user)
  );
  return { ...outcome, skipped: outcome.skipped + invalid };
}

/** Staff unsubscribe someone who asked them to: recorded as theirs, and pushed to Resend by the next sync. */
export async function unsubscribeContact(rawCustomerId: unknown): Promise<void> {
  const user = await assertMarketing();
  const customerId = parse(idSchema, rawCustomerId);
  await runUseCase(
    recordConsent,
    { customerId, kind: "MARKETING_EMAIL", given: false, source: staffConsentSource(user.id) },
    staffActor(user)
  );
}

/* ── Sync to Resend ─────────────────────────────────────────────────── */

/** Contacts one click pushes: about 15 seconds of Resend calls. The page calls again until none are left. */
const SYNC_NOW_LIMIT = 40;

/**
 * "Sync to Resend": the marketing-sync job's work, a slice at a time. The
 * page passes back the contacts Resend refused so far, so the next slice
 * moves on to the rest.
 */
export async function syncContactsNow(raw: unknown): Promise<SyncNowResult> {
  await assertMarketing();
  const { skipIds } = parse(syncNowSchema, raw ?? {});
  const { result, failedIds } = await syncResendSliceFlow({ limit: SYNC_NOW_LIMIT, skipIds });
  const remaining = await contactReads.pendingCount(db, testAddressesOnly());
  const notes = result.notes ?? [];
  return {
    pushed: (result.counts.pushed ?? 0) + (result.counts.unsubscribedInResend ?? 0),
    remaining,
    read: result.counts.waiting ?? 0,
    failedIds,
    refused: failedIds.length > 0 ? (notes.find((n) => !n.startsWith("Stopped")) ?? null) : null,
    error: notes.find((n) => n.startsWith("Stopped at")) ?? null,
  };
}

/* ── Mailing address ────────────────────────────────────────────────── */

/** The postal address every campaign's footer carries. A settings change (settings:edit, super admins), logged. */
export async function updateMailingAddress(raw: unknown): Promise<void> {
  const user = await assertCan({ settings: ["edit"] });
  const mailingAddress = parse(mailingAddressSchema, raw);
  await runUseCase(updatePolicy, { mailingAddress }, staffActor(user));
}

/* ── Campaigns ──────────────────────────────────────────────────────── */

export async function createCampaign(): Promise<string> {
  const user = await assertMarketing();
  const { campaignId } = await runUseCase(
    marketingUseCases.createCampaign,
    { name: "Untitled campaign" },
    staffActor(user)
  );
  return campaignId;
}

/** The editor: the campaign, who it can go to, and what still blocks sending. Null when it doesn't exist. */
export async function getCampaignEditor(rawId: unknown): Promise<{
  campaign: Campaign;
  audiences: CampaignAudience[];
  /** Every change still on its way to Resend. */
  pending: number;
  /** The unsubscribes among them: sending waits for these. */
  pendingUnsubscribes: number;
  mailingAddress: string | null;
  from: string;
} | null> {
  await assertMarketing();
  const id = idSchema.safeParse(rawId);
  if (!id.success) return null;
  const [campaign, summary, policy, pendingUnsubscribes] = await Promise.all([
    getCampaign(db, id.data),
    summaryOf(),
    getPolicy(db),
    contactReads.pendingCount(db, testAddressesOnly(), { unsubscribesOnly: true }),
  ]);
  if (!campaign) return null;
  const audiences: CampaignAudience[] = [
    { value: AUDIENCE_ALL, label: listLabel(AUDIENCE_ALL), size: summary.subscribed },
    ...summary.lists.map((l) => ({ value: l.source, label: l.label, size: l.subscribed })),
  ];
  if (!audiences.some((a) => a.value === campaign.audience)) {
    audiences.push({ value: campaign.audience, label: listLabel(campaign.audience), size: 0 });
  }
  return {
    campaign,
    audiences,
    pending: summary.pending,
    pendingUnsubscribes,
    mailingAddress: policy.mailingAddress,
    from: MARKETING_FROM,
  };
}

export async function saveCampaignDraft(rawId: unknown, raw: unknown): Promise<void> {
  const user = await assertMarketing();
  const campaignId = parse(idSchema, rawId);
  const fields = parse(campaignDraftSchema, raw);
  await runUseCase(marketingUseCases.saveCampaignDraft, { campaignId, fields }, staffActor(user));
}

export async function deleteCampaignDraft(rawId: unknown): Promise<void> {
  const user = await assertMarketing();
  await runUseCase(
    marketingUseCases.deleteCampaignDraft,
    { campaignId: parse(idSchema, rawId) },
    staffActor(user)
  );
}

export async function sendCampaignTest(rawId: unknown, rawTo: unknown): Promise<void> {
  const user = await assertMarketing();
  const input = parse(testSendSchema, { campaignId: rawId, to: rawTo });
  const address = cleanEmail(input.to);
  if (!address.ok) throw new UserFacingError("Enter a valid email address for the test.");
  await sendCampaignTestFlow(
    {
      campaignId: input.campaignId,
      to: address.email,
      firstName: greetingName(user.firstName || user.name),
    },
    staffActor(user)
  );
}

/** Send now (no time) or schedule. */
export async function sendCampaign(
  rawId: unknown,
  rawScheduledAt: unknown
): Promise<{ recipients: number; scheduled: boolean }> {
  const user = await assertMarketing();
  const input = parse(sendCampaignSchema, { campaignId: rawId, scheduledAt: rawScheduledAt });
  return sendCampaignFlow(input, staffActor(user));
}

export async function cancelScheduledCampaign(rawId: unknown): Promise<void> {
  const user = await assertMarketing();
  await cancelScheduledCampaignFlow({ campaignId: parse(idSchema, rawId) }, staffActor(user));
}
