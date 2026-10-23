import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { PayoutMethod } from "@/shared/domain/values";
import { KOS_CONTACT_PHONE, type DraftBlock, type EmailDraft } from "./draft";
import { hi, longDate, money, shortDate } from "./format";
import type { Built } from "./guest";
import type { OwnerPayoutLine, TemplateData } from "./index";

/**
 * Account, owner and team templates: an email draft (laid out by
 * ./layout.ts) and a text each. The account
 * wording is today's (shared/lib/auth/auth.ts, owner-accounts.data.ts,
 * owner-payouts.service.ts).
 */

/** One message, one button: the account emails' shape. */
function accountEmail(i: {
  name: string | null;
  subject: string;
  previewText: string;
  lead: string;
  button: { label: string; url: string } | null;
  footnote: string;
  extra?: DraftBlock[];
}): EmailDraft {
  return {
    subject: i.subject,
    previewText: i.previewText,
    layout: "brand",
    greeting: hi(i.name),
    blocks: [
      { kind: "paragraph", text: i.lead },
      ...(i.extra ?? []),
      ...(i.button ? [{ kind: "action" as const, ...i.button }] : []),
      { kind: "note", text: i.footnote },
    ],
    signOff: null,
    footer: "contact",
  };
}

/** "Mar 4 · KOS-1042 · Azimut 60" → "$800.00" */
const payoutRow = (p: OwnerPayoutLine) => ({
  label: `${shortDate(p.tripDate)} · ${p.tripRef} · ${p.boatName}`,
  value: money(p.amountCents),
});

const PAID_HOW: Record<PayoutMethod, string> = {
  STRIPE: " by direct deposit",
  ZELLE: " by Zelle",
  OUTSIDE_APP: "",
};

/** "2026-10" → "October 2026". */
const monthLabel = (month: string) => format(parseISO(`${month}-01`), "MMMM yyyy");

/** An ISO time as "October 29" (in UTC: an invite has no region). */
const utcDay = (iso: string) => formatInTimeZone(new Date(iso), "UTC", "MMMM d");

export const accountTemplates = {
  "auth.sign_in_code": (d: TemplateData["auth.sign_in_code"]): Built => ({
    email: accountEmail({
      name: null,
      subject: "Your KOS Yachts sign-in code",
      previewText: `Your code is ${d.code}.`,
      lead: `Your sign-in code is ${d.code}. It works for ${d.expiresInMinutes} minutes.`,
      button: null,
      footnote:
        "Didn't try to sign in? You can ignore this email; nobody can sign in without the code.",
    }),
    sms: `Your KOS Yachts code is ${d.code}. It works for ${d.expiresInMinutes} minutes.`,
  }),

  "auth.verify_email": (d: TemplateData["auth.verify_email"]): Built => ({
    email: accountEmail({
      name: d.name,
      subject: "Confirm your email — KOS Yachts",
      previewText: "One click to confirm your email address.",
      lead: "Please confirm this is your email address. It's where we send proposals, receipts and trip details.",
      button: { label: "Confirm my email", url: d.url },
      footnote: "Didn't create an account with us? You can ignore this email.",
    }),
    sms: `KOS Yachts: confirm your email here: ${d.url}`,
  }),

  "auth.reset_password": (d: TemplateData["auth.reset_password"]): Built => ({
    email: d.accountSetup
      ? accountEmail({
          name: d.name,
          subject: "Set up your KOS Yachts account",
          previewText: "Choose a password to finish setting up your account.",
          lead: 'An account has been created for you at KOS Yachts. Choose a password to sign in. The link works for one hour; after that, use "Forgot password" on the sign-in page with this email.',
          button: { label: "Choose a password", url: d.url },
          footnote: "Not expecting this? You can ignore this email.",
        })
      : accountEmail({
          name: d.name,
          subject: "Reset your password — KOS Yachts",
          previewText: "Use this link to choose a new password.",
          lead: "We received a request to reset the password on your KOS Yachts account. The link below works for one hour.",
          button: { label: "Choose a new password", url: d.url },
          footnote: "Didn't ask for this? You can ignore this email; your password stays the same.",
        }),
    sms: `KOS Yachts: choose a new password here: ${d.url}`,
  }),

  "auth.change_email": (d: TemplateData["auth.change_email"]): Built => ({
    email: accountEmail({
      name: d.name,
      subject: "Approve your new email — KOS Yachts",
      previewText: `Approve changing your sign-in email to ${d.newEmail}.`,
      lead: `Someone asked to change the email on your KOS Yachts account to ${d.newEmail}. If that was you, approve it below and we'll send a confirmation to the new address.`,
      button: { label: "Approve the change", url: d.url },
      footnote:
        "Didn't ask for this? Ignore this email and change your password; your email stays the same.",
    }),
    sms: `KOS Yachts: approve changing your email to ${d.newEmail}: ${d.url}`,
  }),

  "owner.paid": (d: TemplateData["owner.paid"]): Built => {
    const how = PAID_HOW[d.method];
    const trips = d.payouts.length === 1 ? "1 charter" : `${d.payouts.length} charters`;
    const footnote =
      d.method === "STRIPE"
        ? `Bank deposits usually land in 1 to 2 business days; your Stripe dashboard (from Earnings) shows it. Questions? Call or text ${KOS_CONTACT_PHONE}.`
        : d.method === "ZELLE"
          ? `Zelle usually arrives within minutes. Don't see it? Call or text ${KOS_CONTACT_PHONE}.`
          : `Questions? Call or text ${KOS_CONTACT_PHONE}.`;
    return {
      email: accountEmail({
        name: d.ownerName,
        subject: `KOS sent you ${money(d.totalCents)}`,
        previewText: `For ${trips}.`,
        lead: `KOS sent you ${money(d.totalCents)}${how} for ${trips}.`,
        button: d.earningsUrl ? { label: "See your earnings", url: d.earningsUrl } : null,
        footnote,
        extra: [
          {
            kind: "rows",
            title: "Charters",
            rows: [
              ...d.payouts.map(payoutRow),
              { label: "Total", value: money(d.totalCents), strong: true },
            ],
          },
        ],
      }),
      sms: `KOS Yachts: we sent you ${money(d.totalCents)}${how} for ${trips}.`,
    };
  },

  "owner.invite": (d: TemplateData["owner.invite"]): Built => {
    const who = d.invitedBy ?? "KOS Yachts";
    const what =
      d.role === "OWNER"
        ? "You'll see the boats, calendar, charters and earnings, and can invite your own team."
        : "You'll see the boats, calendar and charters.";
    return {
      email: accountEmail({
        name: null,
        subject: `You're invited to ${d.accountName} on KOS Yachts`,
        previewText: `${who} added you as ${d.role === "OWNER" ? "an owner" : "a manager"} of ${d.accountName}.`,
        lead: `${who} added you as ${d.role === "OWNER" ? "an owner" : "a manager"} of ${d.accountName} in the KOS owner portal. ${what}`,
        button: { label: "Accept invite", url: d.acceptUrl },
        footnote: `This link works until ${utcDay(d.expiresAt)}, with this email address only. If you weren't expecting it, you can ignore this email.`,
      }),
      sms: `KOS Yachts: ${who} invited you to ${d.accountName}. Accept: ${d.acceptUrl}`,
    };
  },

  "owner.insurance_expiring": (d: TemplateData["owner.insurance_expiring"]): Built => {
    const date = longDate(d.expiry);
    if (d.audience === "team") {
      return {
        email: teamDraft({
          subject: `Insurance expiring: ${d.boatName}`,
          heading: `${d.boatName}'s insurance expires ${date}`,
          rows: [
            { label: "Boat", value: d.boatName },
            { label: "Expires", value: date },
          ],
          note: "A boat with expired insurance can't be booked. Ask the owner for the renewed policy.",
          link: d.boatUrl,
        }),
        sms: `KOS: ${d.boatName}'s insurance expires ${date}.`,
      };
    }
    return {
      email: accountEmail({
        name: null,
        subject: `${d.boatName}'s insurance expires ${date}`,
        previewText: "Send us the renewed policy so the boat stays bookable.",
        lead: `The insurance on ${d.boatName} expires on ${date}. Please send us the renewed policy before then: a boat with expired insurance can't be booked.`,
        button: d.boatUrl ? { label: "Open your boat", url: d.boatUrl } : null,
        footnote: `Already renewed? Reply to this email with the new policy. Questions? Call or text ${KOS_CONTACT_PHONE}.`,
      }),
      sms: `KOS Yachts: the insurance on ${d.boatName} expires ${date}. Please send us the renewed policy.`,
    };
  },

  "owner.monthly_statement": (d: TemplateData["owner.monthly_statement"]): Built => {
    const month = monthLabel(d.month);
    return {
      email: accountEmail({
        name: d.ownerName,
        subject: `Your KOS statement for ${month}`,
        previewText: `${month}: ${money(d.ownerPayCents)} owner pay, ${money(d.paidCents)} paid.`,
        lead: `Here's your statement for ${month}: the charters on your boats, your pay for them, and what KOS sent you.`,
        button: d.earningsUrl ? { label: "See your earnings", url: d.earningsUrl } : null,
        footnote: `Something look wrong? Reply to this email or call or text ${KOS_CONTACT_PHONE}.`,
        extra: [
          {
            kind: "rows",
            title: "Charters",
            rows:
              d.trips.length > 0
                ? d.trips.map(payoutRow)
                : [{ label: "No charters this month", value: money(0) }],
          },
          {
            kind: "rows",
            title: "Summary",
            rows: [
              { label: "Your pay", value: money(d.ownerPayCents) },
              { label: "Paid to you", value: money(d.paidCents) },
              { label: "Still owed", value: money(d.owedCents), strong: d.owedCents > 0 },
            ],
          },
          ...(d.payouts.length > 0
            ? [{ kind: "rows" as const, title: "Payouts", rows: d.payouts.map(payoutRow) }]
            : []),
        ],
      }),
      sms: `KOS Yachts: your ${month} statement: ${money(d.ownerPayCents)} owner pay, ${money(d.paidCents)} paid, ${money(d.owedCents)} owed.`,
    };
  },

  "team.alert": (a: TemplateData["team.alert"]): Built => ({
    email: teamDraft({
      subject: a.subject,
      heading: a.heading,
      rows: a.lines.flatMap((l) =>
        l.value != null && l.value.trim() !== "" ? [{ label: l.label, value: l.value }] : []
      ),
      note: a.note ?? null,
      link: a.link ?? null,
    }),
    sms: `KOS: ${a.subject}${a.link ? ` ${a.link}` : ""}`,
  }),
} satisfies {
  [K in keyof TemplateData as K extends `guest.${string}` ? never : K]: (
    d: TemplateData[K]
  ) => Built;
};

/** The team layout: subject, heading, label/value lines, a note and a link (section 7). */
function teamDraft(i: {
  subject: string;
  heading: string;
  rows: { label: string; value: string }[];
  note: string | null;
  link: string | null;
}): EmailDraft {
  const blocks: DraftBlock[] = [];
  if (i.rows.length > 0) blocks.push({ kind: "rows", title: null, rows: i.rows });
  if (i.note) blocks.push({ kind: "note", text: i.note });
  if (i.link) blocks.push({ kind: "action", label: "Open in admin", url: i.link });
  return {
    subject: i.subject,
    previewText: i.heading,
    layout: "team",
    greeting: null,
    heading: i.heading,
    blocks,
    signOff: null,
    footer: "none",
  };
}
