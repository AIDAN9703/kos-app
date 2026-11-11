import "server-only";

import { z } from "zod";

import { db } from "@/database/client";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import type { WebsiteForm } from "@/shared/domain/values";
import { systemActor } from "@/shared/lib/auth/actor";
import { parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { checkRateLimit, getClientIp } from "@/shared/lib/utils/rate-limit";
import { emailSchema, phoneRequiredSchema } from "@/shared/lib/validation/common";
import {
  requestToBookSchema,
  termCharterInquirySchema,
} from "@/features/inquiries/inquiry.validation";
import { submitInquiry, type SubmitInquiryInput } from "./use-cases";

/**
 * The website's question forms (rule 5.1): the home page, the contact page,
 * the term charters page and a question about one boat. An inquiry is a
 * question, not a booking, so no account is needed. Each one lands as a NEW
 * inquiry, unassigned, with the "we got your question" email and a team alert
 * (submitInquiry). Rate-limited per address and per email, so a form can't be
 * used to flood the inbox or someone's mailbox.
 */

const TEN_MINUTES = 10 * 60 * 1000;

/** Five sends per form per address and three per email, every ten minutes. */
async function throttle(form: WebsiteForm, email: string): Promise<void> {
  const ip = await getClientIp();
  const perIp = checkRateLimit(`inquiry:${form}:ip:${ip}`, { limit: 5, windowMs: TEN_MINUTES });
  const perEmail = checkRateLimit(`inquiry:email:${email.trim().toLowerCase()}`, {
    limit: 3,
    windowMs: TEN_MINUTES,
  });
  if (!perIp.allowed || !perEmail.allowed) {
    throw new UserFacingError("You've sent a few already. Please try again in a few minutes.", 409);
  }
}

/** The forms act as the website: nobody on staff is behind them. */
function websiteActor(form: WebsiteForm) {
  return systemActor(`website form: ${form.toLowerCase()}`);
}

/**
 * A budget typed as text ("5000", "$5,000", "$10k") in cents. The first number
 * anchors a range ("$10k–$25k"); words alone ("Flexible") give null and stay in
 * the message instead.
 */
function budgetCents(budget: string | undefined): number | null {
  const match = budget?.trim().match(/\$?\s*([\d,]+(?:\.\d+)?)\s*([kK])?/);
  if (!match?.[1]) return null;
  let dollars = Number(match[1].replace(/,/g, ""));
  if (match[2]) dollars *= 1000;
  return Number.isFinite(dollars) && dollars > 0 ? Math.round(dollars * 100) : null;
}

function guestCount(guests: string | number | undefined): number | null {
  const n = typeof guests === "number" ? guests : parseInt(guests ?? "", 10);
  return Number.isSafeInteger(n) && n > 0 && n <= 1000 ? n : null;
}

/** The message, with a budget that says more than a figure ("Under $10k") kept in it. */
function messageWith(parts: (string | null | undefined)[], budget?: string): string | null {
  const label = budget?.trim();
  const keepLabel = Boolean(label) && !/^\$?\s*[\d,]+(?:\.\d+)?$/.test(label ?? "");
  const all = [...parts.map((p) => p?.trim() || null), keepLabel ? `Budget: ${label}` : null];
  const text = all.filter(Boolean).join("\n\n");
  return text || null;
}

/** A date input's "YYYY-MM-DD", else null. */
function dateOrNull(value: string | undefined): string | null {
  const v = value?.trim();
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** The contact on a form, with SMS consent recorded only when the box was ticked (rule 14.1). */
function contactFrom(
  f: { name: string; email: string; phone?: string | null; smsConsent?: boolean },
  form: WebsiteForm
): SubmitInquiryInput["contact"] {
  const source = `website:${form.toLowerCase()}`;
  return {
    name: f.name.trim(),
    email: f.email.trim().toLowerCase(),
    phone: f.phone?.trim() || null,
    source,
    ...(f.smsConsent ? { smsConsent: { given: true, source } } : {}),
  };
}

type GeneralForm = z.output<typeof requestToBookSchema>;

/** The home page and contact page forms share their fields (requestToBookSchema). */
async function submitDayCharterQuestion(raw: unknown, form: "HOME" | "CONTACT"): Promise<void> {
  const v: GeneralForm = parseOrThrow(requestToBookSchema, raw);
  await throttle(form, v.email);
  const preferredDate = dateOrNull(v.date);
  await runUseCase(
    submitInquiry,
    {
      contact: contactFrom(v, form),
      channel: "WEBSITE",
      websiteForm: form,
      message: messageWith([v.message], v.budget),
      preferredDate,
      dateFlexible: preferredDate === null,
      preferredTimeOfDay: v.timeOfDay ?? (preferredDate ? "FLEXIBLE" : null),
      guestCount: guestCount(v.guests),
      budgetCents: budgetCents(v.budget),
    },
    websiteActor(form)
  );
}

/** The home page's "Ready for your next adventure?" form and the plan sentence. */
export async function submitGeneralInquiry(raw: unknown): Promise<void> {
  await submitDayCharterQuestion(raw, "HOME");
}

/** The contact page's form. */
export async function submitContactForm(raw: unknown): Promise<void> {
  await submitDayCharterQuestion(raw, "CONTACT");
}

/** The term charter form's length buckets, as the fewest days. */
const TERM_DAYS: Record<string, number | null> = {
  "3-6 days": 3,
  "1 week": 7,
  "2 weeks": 14,
  "3+ weeks": 21,
  Flexible: null,
};

/** The term charters page: several days, usually somewhere specific. */
export async function submitTermCharterInquiry(raw: unknown): Promise<void> {
  const v = parseOrThrow(termCharterInquirySchema, raw);
  await throttle("TERM_CHARTER", v.email);
  const preferredDate = dateOrNull(v.startDate);
  const accommodations = v.accommodations?.trim();
  await runUseCase(
    submitInquiry,
    {
      contact: contactFrom(v, "TERM_CHARTER"),
      channel: "WEBSITE",
      websiteForm: "TERM_CHARTER",
      message: messageWith(
        [v.message, accommodations ? `Accommodations: ${accommodations}` : null],
        v.budget
      ),
      preferredDate,
      dateFlexible: preferredDate === null,
      durationDays: v.duration ? (TERM_DAYS[v.duration] ?? null) : null,
      destination: v.destination?.trim() || null,
      guestCount: guestCount(v.guests),
      budgetCents: budgetCents(v.budget),
    },
    websiteActor("TERM_CHARTER")
  );
}

const boatQuestionSchema = z.object({
  boatId: z.string().uuid("That boat isn't valid."),
  name: z.string().trim().min(2, "Enter your name.").max(200),
  email: emailSchema,
  phone: z.union([phoneRequiredSchema, z.literal("")]).optional(),
  message: z.string().trim().min(1, "Write your question.").max(5000),
  date: z.string().optional(),
  guests: z.union([z.string(), z.number()]).optional(),
  smsConsent: z.boolean().default(false),
  termsAgreed: z.literal(true, {
    errorMap: () => ({ message: "You must agree to the terms and conditions" }),
  }),
});

/** A question about one boat, from its page. The inquiry carries the boat and its region. */
export async function submitBoatQuestion(raw: unknown): Promise<void> {
  const v = parseOrThrow(boatQuestionSchema, raw);
  await throttle("BOAT_PAGE", v.email);
  const boat = (await getBoatRuleFacts(db, [v.boatId])).get(v.boatId);
  if (!boat || !boat.active) throw new UserFacingError("That boat isn't listed any more.", 404);
  const preferredDate = dateOrNull(v.date);
  await runUseCase(
    submitInquiry,
    {
      contact: contactFrom(v, "BOAT_PAGE"),
      channel: "WEBSITE",
      websiteForm: "BOAT_PAGE",
      message: v.message,
      boatId: boat.boatId,
      regionId: boat.regionId,
      preferredDate,
      dateFlexible: preferredDate === null,
      guestCount: guestCount(v.guests),
    },
    websiteActor("BOAT_PAGE")
  );
}
