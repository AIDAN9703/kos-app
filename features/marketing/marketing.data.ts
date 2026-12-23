import "server-only";

import type { ZodType } from "zod";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { updatePolicy } from "@/features/app-settings/use-cases";
import { recordConsent } from "@/features/customers/use-cases";
import { latestJobRuns } from "@/features/jobs/queries/job-runs.reads";
import { bookedWithCodes, offerMoney } from "@/features/offers/queries/offer-results.reads";
import { countOfferUses, listOffers } from "@/features/offers/queries/offers.reads";
import { failedStepNames } from "@/features/reports/domain/needs-you";
import { greetingName } from "@/shared/domain/contact";
import { isMonth, monthOf, teamToday } from "@/shared/domain/local-time";
import { staffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { InvalidFields, UserFacingError, invalidFieldsFrom } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { refreshCampaignResultsFlow } from "./campaign-results.flow";
import {
  cancelScheduledCampaignFlow,
  sendCampaignFlow,
  sendCampaignTestFlow,
} from "./campaigns.flow";
import { calendarOf } from "./domain/calendar";
import { canGoInEmail, toCampaignOffer } from "./domain/campaign-offer";
import type { CampaignSender } from "./domain/campaign-words";
import { AUDIENCE_ALL, checkImportListName, listLabel, staffConsentSource } from "./domain/lists";
import { hasUnsubscribed } from "./domain/mailable";
import { addressProblem, campaignsOverview, endsFirst, syncProblem } from "./domain/overview";
import type { UnsubscribeCheckResult } from "./domain/resend-check";
import { contactsCsv, contactsFileName } from "./lib/contact-export";
import { cleanEmail } from "./lib/contact-import";
import { checkImportAddress, type ImportMode } from "./lib/import-file";
import { MARKETING_FROM, marketingIsProduction } from "./marketing.config";
import type {
  AddPersonOutcome,
  Campaign,
  CampaignAudience,
  CampaignBookings,
  CampaignListItem,
  CampaignOffer,
  ContactsExport,
  ContactSummary,
  ImportOutcome,
  ImportPreview,
  MarketingCalendar,
  MarketingContactRow,
  MarketingOverview,
  SyncNowResult,
} from "./marketing.types";
import {
  addPersonSchema,
  campaignDraftSchema,
  contactExportSchema,
  contactListSchema,
  createCampaignSchema,
  idSchema,
  importBatchSchema,
  importCheckSchema,
  mailingAddressSchema,
  planCampaignSchema,
  sendCampaignSchema,
  syncNowSchema,
  testSendSchema,
  unsubscribeCheckSchema,
} from "./marketing.validation";
import {
  campaignSender,
  offerAsEmailed,
  countSentWithOffer,
  getCampaign,
  listCampaigns,
} from "./queries/campaigns.reads";
import * as contactReads from "./queries/contacts.reads";
import { checkUnsubscribesWithResendFlow, syncResendSliceFlow } from "./resend-sync.flow";
import * as marketingUseCases from "./use-cases";

/**
 * Marketing (marketing:send): the mailing list, read from and written to
 * `customer` (rule 14.2), adding people, its download, campaigns and sending. The Resend webhook
 * has its own door (resend-webhook.data.ts) and the hourly sync is a job.
 */

const assertMarketing = () => assertCan({ marketing: ["send"] });

/** Parsed input, or InvalidFields whose message is the first problem (it shows as a toast). */
function parse<T>(schema: ZodType<T>, raw: unknown): T {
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
    unsubscribed: s.unsubscribed,
    pending: s.pending,
    lists: s.lists.map((l) => ({ ...l, label: listLabel(l.source) })),
    allLists: s.allLists.map((l) => ({ ...l, label: listLabel(l.source) })),
  };
}

/* ── Overview, calendar and contacts ────────────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Marketing's front page: the last 30 days in numbers, what goes out next, and what's wrong. The
 * money booked needs trip:view-economics, as on an offer's page.
 */
export async function getMarketingOverview(): Promise<MarketingOverview> {
  const me = await assertMarketing();
  const now = new Date();
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const [list, campaigns, booked, offers, policy, waiting, runs] = await Promise.all([
    contactReads.peopleOnList(db, since),
    listCampaigns(db),
    bookedWithCodes(db, since),
    listOffers(db, now),
    getPolicy(db),
    contactReads.pendingCount(db, testAddressesOnly()),
    latestJobRuns(db),
  ]);
  const { sent, notSent, spam, ...rest } = campaignsOverview(campaigns, { since, now });
  const lastSync = runs.find((r) => r.job === "marketing-sync");
  return {
    people: list.people,
    joined30: list.joined,
    ...rest,
    bookedWithCodes30: booked.trips,
    bookedCents30: can(me, { trip: ["view-economics"] }) ? booked.bookedCents : null,
    liveOffers: offers.filter((o) => o.status === "LIVE").sort(endsFirst),
    setup: { offer: offers.some(canGoInEmail), sent },
    problems: [
      ...addressProblem(policy.mailingAddress, can(me, { settings: ["edit"] })),
      ...notSent,
      ...spam,
      ...syncProblem(waiting, failedStepNames(lastSync?.result).includes("marketing-sync")),
    ],
  };
}

/** Further than this and the address was typed by hand: its weeks can't even be worked out. */
const CALENDAR_MONTHS = { first: "2020-01", last: "2099-12" };

/** One month of the calendar, "2026-12": the month now for anything else. */
export async function getMarketingCalendar(rawMonth: unknown): Promise<MarketingCalendar> {
  await assertMarketing();
  const now = new Date();
  const { first, last } = CALENDAR_MONTHS;
  const asked = isMonth(rawMonth) && rawMonth >= first && rawMonth <= last ? rawMonth : null;
  const month = asked ?? monthOf(teamToday(now));
  const [campaigns, offers] = await Promise.all([listCampaigns(db), listOffers(db, now)]);
  return calendarOf(month, campaigns, offers);
}

/** The offers an email can go out with: on now or coming up, and not only for picked guests. */
export async function getCampaignOffers(): Promise<CampaignOffer[]> {
  await assertMarketing();
  const offers = await listOffers(db, new Date());
  return offers.filter(canGoInEmail).map(toCampaignOffer);
}

/** The Campaigns page: every campaign, and who they come from. */
export async function getCampaignsPage(): Promise<{
  campaigns: CampaignListItem[];
  mailingAddress: string | null;
  /** The mailing address is a setting: a super admin's to change (settings:edit). */
  canEditAddress: boolean;
  from: string;
}> {
  const me = await assertMarketing();
  const [campaigns, policy] = await Promise.all([listCampaigns(db), getPolicy(db)]);
  return {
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

/** The Mailing list: who gets marketing email and who asked to stop, as the page filters it. */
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
      status: r.status,
      consentAt: r.marketingConsentAt,
      consentHow: r.marketingConsentSource,
      unsubscribedAt: r.marketingUnsubscribedAt,
      createdAt: r.createdAt,
    })),
  };
}

/* ── Add contacts ───────────────────────────────────────────────────── */

/** The addresses a file can use, tidied and each once: checked here again, not trusted. */
function usable<T extends { email: string }>(rows: T[], mode: ImportMode): T[] {
  const byEmail = new Map<string, T>();
  for (const row of rows) {
    const check = checkImportAddress(row.email, mode);
    if (check.ok && !byEmail.has(check.email)) {
      byEmail.set(check.email, { ...row, email: check.email });
    }
  }
  return [...byEmail.values()];
}

/**
 * Before a file is saved: how many of its people nothing would happen to.
 * Adding, the ones already in KOS and the ones the rule leaves out;
 * unsubscribing, the ones already unsubscribed.
 */
export async function previewImport(raw: unknown): Promise<ImportPreview> {
  await assertMarketing();
  const input = parse(importCheckSchema, raw);
  const emails = usable(
    input.emails.map((email) => ({ email })),
    input.mode
  ).map((p) => p.email);
  const known = await contactReads.marketingStateByEmail(db, emails);
  if (input.mode === "OPT_OUT") {
    return { unchanged: known.filter(hasUnsubscribed).length, leftOut: 0 };
  }
  const leftOut = await contactReads.leftOutByEmail(db, emails);
  return { unchanged: known.length, leftOut: leftOut.size };
}

/** One batch of a file of people, to add or to unsubscribe (importContacts). The page sends them one by one. */
export async function importContacts(raw: unknown): Promise<ImportOutcome> {
  const user = await assertMarketing();
  const input = parse(importBatchSchema, raw);
  const list = checkImportListName(input.list);
  if (!list.ok) throw new UserFacingError(list.message);
  const part = (v: string | null | undefined) => v?.trim().slice(0, 80) || null;
  const people = usable(input.people, input.mode).map((p) => ({
    email: p.email,
    firstName: part(p.firstName),
    lastName: part(p.lastName),
  }));
  if (people.length === 0) return { changed: 0, unchanged: 0, leftOut: 0 };
  return runUseCase(
    marketingUseCases.importContacts,
    { mode: input.mode, list: list.name, people },
    staffActor(user)
  );
}

/** Add contacts > Single contact: puts one address on the list, or says where they already stand. */
export async function addPersonToList(raw: unknown): Promise<AddPersonOutcome> {
  const user = await assertMarketing();
  const input = parse(addPersonSchema, raw);
  const check = checkImportAddress(input.email, "ADD");
  if (!check.ok) {
    const message =
      check.reason === "bookingSite"
        ? "This is a booking site address. Enter the customer's own email address."
        : check.reason === "throwaway"
          ? "Disposable and spam addresses can't be added."
          : "Enter a valid email address.";
    throw new InvalidFields({ email: [message] }, message);
  }
  return runUseCase(
    marketingUseCases.addToMailingList,
    { email: check.email, name: input.name },
    staffActor(user)
  );
}

/* ── Download and unsubscribe ───────────────────────────────────────── */

/**
 * Mailing list > Export contacts: everyone the screen's filter shows (its
 * search, list and view) as a CSV, logged on whoever took it with how many
 * and which filter (exportMailingList). Checks access itself: the route that
 * serves the file is only a door.
 */
export async function exportMarketingContacts(raw: unknown): Promise<ContactsExport> {
  const user = await assertMarketing();
  const f = parse(contactExportSchema, raw ?? {});
  const rows = await runUseCase(
    marketingUseCases.exportMailingList,
    {
      text: f.search || undefined,
      source: f.list || undefined,
      filter: f.filter ?? undefined,
      testAddressesOnly: testAddressesOnly(),
    },
    staffActor(user)
  );
  return { fileName: contactsFileName(new Date()), csv: contactsCsv(rows), rows: rows.length };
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
 * moves on to the rest. The page gets plain words (the flow's `page`);
 * Resend's own messages go to the server log.
 */
export async function syncContactsNow(raw: unknown): Promise<SyncNowResult> {
  await assertMarketing();
  const { skipIds } = parse(syncNowSchema, raw ?? {});
  const { result, failedIds, page } = await syncResendSliceFlow({
    limit: SYNC_NOW_LIMIT,
    skipIds,
  });
  if (result.counts.failed) {
    console.error("[marketing] Sync to Resend:", (result.notes ?? []).join(" | "));
  }
  const remaining = await contactReads.pendingCount(db, testAddressesOnly());
  const { pushed = 0, takenOff = 0, unsubscribedInResend = 0, deleted = 0 } = result.counts;
  return {
    pushed: pushed + takenOff + unsubscribedInResend + deleted,
    remaining,
    read: result.counts.waiting ?? 0,
    failedIds,
    refused: page.refused,
    error: page.stopped,
  };
}

/**
 * "Sync unsubscribes", once, for unsubscribes KOS missed: one call reads
 * about 20 seconds of Resend's contacts and records each one Resend shows
 * unsubscribed whom KOS still has subscribed. The page calls again with
 * `next` until it is null; it is finished when `next` and `error` are both
 * null. Outside production only test addresses.
 */
export async function checkUnsubscribesWithResend(raw: unknown): Promise<UnsubscribeCheckResult> {
  const user = await assertMarketing();
  const { after } = parse(unsubscribeCheckSchema, raw ?? {});
  return checkUnsubscribesWithResendFlow({ after }, staffActor(user));
}

/* ── Mailing address ────────────────────────────────────────────────── */

/** The postal address every campaign's footer carries. A settings change (settings:edit, super admins), logged. */
export async function updateMailingAddress(raw: unknown): Promise<void> {
  const user = await assertCan({ settings: ["edit"] });
  const mailingAddress = parse(mailingAddressSchema, raw);
  await runUseCase(updatePolicy, { mailingAddress }, staffActor(user));
}

/* ── Campaigns ──────────────────────────────────────────────────────── */

/** A new draft from a starter, with the offer and the planned day given, if any. Returns its id. */
export async function createCampaign(raw: unknown): Promise<string> {
  const user = await assertMarketing();
  const input = parse(createCampaignSchema, raw);
  const { campaignId } = await runUseCase(
    marketingUseCases.createCampaign,
    input,
    staffActor(user)
  );
  return campaignId;
}

/** Plans a draft for a day on the calendar, or for none: { campaignId, day }. */
export async function planCampaign(raw: unknown): Promise<void> {
  const user = await assertMarketing();
  await runUseCase(
    marketingUseCases.planCampaign,
    parse(planCampaignSchema, raw),
    staffActor(user)
  );
}

/** Opening a campaign that went out: its results again, when they're over 15 minutes old. */
export async function refreshCampaignResults(rawId: unknown): Promise<{ changed: boolean }> {
  const user = await assertMarketing();
  const campaignId = parse(idSchema, rawId);
  return refreshCampaignResultsFlow({ campaignId, now: new Date() }, staffActor(user));
}

/** What a campaign that went out with an offer brought in, by the code. The money needs trip:view-economics. */
async function bookingsOf(me: SessionUser, c: Campaign): Promise<CampaignBookings | null> {
  if (c.status !== "SENT" || c.offerId === null) return null;
  const [uses, money, campaigns] = await Promise.all([
    countOfferUses(db, c.offerId),
    can(me, { trip: ["view-economics"] }) ? offerMoney(db, c.offerId) : null,
    countSentWithOffer(db, c.offerId),
  ]);
  return { trips: uses.booked, bookedCents: money?.bookedCents ?? null, campaigns };
}

/** A copy of any campaign as a new draft, "<name> (copy)", by the caller. Returns the copy's id. */
export async function duplicateCampaign(rawId: unknown): Promise<string> {
  const user = await assertMarketing();
  const { campaignId } = await runUseCase(
    marketingUseCases.duplicateCampaign,
    { campaignId: parse(idSchema, rawId) },
    staffActor(user)
  );
  return campaignId;
}

/** The editor: the campaign, who it can go to, and what still blocks sending. Null when it doesn't exist. */
export async function getCampaignEditor(rawId: unknown): Promise<{
  campaign: Campaign;
  /**
   * Each list and how many it reaches. Outside production only test
   * addresses (…@resend.dev) count: the only ones in the "[test]" segments.
   */
  audiences: CampaignAudience[];
  /** Every change still on its way to Resend. */
  pending: number;
  /** The ones among them that take someone off its lists: sending waits for these. */
  pendingRemovals: number;
  mailingAddress: string | null;
  from: string;
  /** Who sent or scheduled it, from the history log; null for a draft or an older send. */
  sentBy: CampaignSender | null;
  /** Trips booked with its code; null until it's sent, or with no offer. */
  bookings: CampaignBookings | null;
  /** Off the live site: only test addresses (…@resend.dev) get campaigns, so the editor says so. */
  testAddressesOnly: boolean;
} | null> {
  const me = await assertMarketing();
  const id = idSchema.safeParse(rawId);
  if (!id.success) return null;
  const [campaign, summary, sizes, policy, pendingRemovals] = await Promise.all([
    getCampaign(db, id.data),
    summaryOf(),
    contactReads.audienceSizes(db, testAddressesOnly()),
    getPolicy(db),
    contactReads.pendingCount(db, testAddressesOnly(), { removalsOnly: true }),
  ]);
  if (!campaign) return null;
  const sizeOf = new Map(sizes.lists.map((l) => [l.source, l]));
  const audiences: CampaignAudience[] = [
    {
      value: AUDIENCE_ALL,
      label: listLabel(AUDIENCE_ALL),
      size: sizes.all,
      ready: sizes.ready,
    },
    ...summary.lists.map((l) => ({
      value: l.source,
      label: l.label,
      size: sizeOf.get(l.source)?.subscribed ?? 0,
      ready: sizeOf.get(l.source)?.ready ?? 0,
    })),
  ];
  if (!audiences.some((a) => a.value === campaign.audience)) {
    const label = listLabel(campaign.audience);
    audiences.push({ value: campaign.audience, label, size: 0, ready: 0 });
  }
  const [sentBy, bookings] = await Promise.all([
    campaign.status === "DRAFT" ? null : campaignSender(db, campaign.id),
    bookingsOf(me, campaign),
  ]);
  // One that went out, or is scheduled, shows its offer as its email does.
  const offer = sentBy && campaign.offer && (await offerAsEmailed(db, campaign.offer, sentBy.at));
  return {
    campaign: offer ? { ...campaign, offer } : campaign,
    audiences,
    pending: summary.pending,
    pendingRemovals,
    mailingAddress: policy.mailingAddress,
    from: MARKETING_FROM,
    sentBy,
    bookings,
    testAddressesOnly: testAddressesOnly(),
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
  if (!address.ok) throw new UserFacingError("Enter a valid email address.");
  await sendCampaignTestFlow(
    {
      campaignId: input.campaignId,
      to: address.email,
      firstName: greetingName(user.firstName || user.name),
    },
    staffActor(user)
  );
}

/** Send now (no time) or schedule, if it's still what the sender saw (`rawReviewed`). */
export async function sendCampaign(
  rawId: unknown,
  rawScheduledAt: unknown,
  rawReviewed: unknown
): Promise<{ recipients: number; scheduled: boolean }> {
  const user = await assertMarketing();
  const input = parse(sendCampaignSchema, {
    campaignId: rawId,
    scheduledAt: rawScheduledAt,
    reviewed: rawReviewed,
  });
  return sendCampaignFlow(input, staffActor(user));
}

/**
 * Cancels a schedule: Resend deletes the broadcast and the campaign is an
 * editable draft again. Refused, and left as it is, when Resend has already
 * sent it or is sending it.
 */
export async function cancelScheduledCampaign(rawId: unknown): Promise<void> {
  const user = await assertMarketing();
  await cancelScheduledCampaignFlow({ campaignId: parse(idSchema, rawId) }, staffActor(user));
}
