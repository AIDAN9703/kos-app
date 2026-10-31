import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { PayoutMethod } from "@/shared/domain/values";
import type { DraftBlock, EmailDraft } from "./draft";
import { hi, longDate, money, shortDate } from "./format";
import type { Built } from "./guest";
import type { OwnerPayoutLine, TemplateData } from "./index";
import type { OwnerCharterTemplate } from "./owner";

/**
 * Account, owner and team templates: an email draft (laid out by
 * ./layout.ts) and a text each. The account wording is kept from the emails
 * sent before the rebuild (sign-in, owner invites, payouts).
 * Owner mail ends with the same contact footer as guest mail, so a footnote
 * never repeats the phone number.
 */

/** One message, one button: the account emails' shape. */
function accountEmail(i: {
  name: string | null;
  subject: string;
  previewText: string;
  lead: string;
  button: { label: string; url: string } | null;
  footnote: string | null;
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
      ...(i.footnote ? [{ kind: "note" as const, text: i.footnote }] : []),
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

/** "2026-10" → "October". */
const monthName = (month: string) => format(parseISO(`${month}-01`), "MMMM");

/**
 * The team's zone, for a time with no region of its own (an owner invite). The
 * zone name goes with the time, so a reader elsewhere can tell.
 */
const TEAM_TIMEZONE = "America/New_York";

/** An ISO time as "October 28 at 9:00 PM EDT", in the team's zone. */
const teamTime = (iso: string) =>
  formatInTimeZone(new Date(iso), TEAM_TIMEZONE, "MMMM d 'at' h:mm a zzz");

/** "10 minutes", "1 minute". */
const minutes = (n: number) => (n === 1 ? "1 minute" : `${n} minutes`);

/** What an emailed code is for, in the words of its email and text. */
function codeWords(d: TemplateData["auth.sign_in_code"]): {
  subject: string;
  preview: string;
  lead: string;
  footnote: string;
  sms: string;
} {
  switch (d.purpose) {
    case "confirm-email":
      return {
        subject: "Your code to confirm your email — KOS Yachts",
        preview: "confirms your email.",
        lead: "Here's your code to confirm the email on your KOS Yachts account.",
        footnote:
          "Didn't ask for this? You can ignore this email. Don't share the code with anyone.",
        sms: "code to confirm your email",
      };
    // To the current address of a confirmed account, before anything goes to the new one.
    case "approve-email-change": {
      const to = d.newEmail ? ` to ${d.newEmail}` : "";
      return {
        subject: "Your code to change your email — KOS Yachts",
        preview: `approves changing your email${to}.`,
        lead: `Someone signed in to your KOS Yachts account asked to change its email${to}. If that was you, here's your code to approve it.`,
        footnote:
          "Didn't ask for this? Don't share the code with anyone, and change your password. Your email stays the same.",
        sms: `code to change your email${to}`,
      };
    }
    // To the new address: whoever reads it can only type the code into the account that asked.
    case "change-email":
      return {
        subject: "Your code to change your KOS Yachts email to this address",
        preview: "makes this the email on your KOS Yachts account.",
        lead: "Here's your code to make this the email on your KOS Yachts account.",
        footnote:
          "Didn't ask for this? You can ignore this email; nothing changes. Don't share the code with anyone.",
        sms: "code to change your email to this address",
      };
    case "sign-in":
      return {
        subject: "Your KOS Yachts sign-in code",
        preview: "is your sign-in code.",
        lead: "Here's your code to sign in to KOS Yachts.",
        footnote:
          "Didn't ask for a code? You can ignore this email. Nobody can sign in as you without it.",
        sms: "sign-in code",
      };
  }
}

/** What changed on the person's two-factor, in plain words: a subject and one sentence. */
function twoFactorNotice(d: TemplateData["auth.two_factor_notice"]): {
  subject: string;
  lead: string;
} {
  switch (d.change) {
    case "on":
      return {
        subject: "Two-factor is on",
        lead: "Two-factor was turned on for your KOS Yachts account. The admin now asks for a code from your authenticator app.",
      };
    case "off":
      return {
        subject: "Two-factor was turned off",
        lead: "Two-factor was turned off for your KOS Yachts account. The admin no longer asks for a code from your authenticator app.",
      };
    case "backup_codes":
      return {
        subject: "New backup codes",
        lead: "New backup codes were made for your KOS Yachts account. The old ones no longer work.",
      };
    case "locked":
      return {
        subject: "Two-factor codes locked",
        lead: d.lockedMinutes
          ? `Too many wrong two-factor codes were entered on your KOS Yachts account, so codes are locked for ${minutes(d.lockedMinutes)}.`
          : "Too many wrong two-factor codes were entered on your KOS Yachts account, so codes are locked until the team resets your two-factor.",
      };
  }
}

export const accountTemplates = {
  // An emailed code says what it's for: signing in, confirming the signed-in
  // account's email, or the profile's email change (approve it from the
  // current address, then make the new address the account's).
  "auth.sign_in_code": (d: TemplateData["auth.sign_in_code"]): Built => {
    const works = `It works for ${minutes(d.expiresInMinutes)}.`;
    const words = codeWords(d);
    return {
      email: accountEmail({
        name: null,
        subject: words.subject,
        previewText: `${d.code} ${words.preview} ${works}`,
        lead: `${words.lead} Enter it on the page that asked for it. ${works}`,
        extra: [{ kind: "code", code: d.code }],
        button: null,
        footnote: words.footnote,
      }),
      sms: `${d.code} is your KOS Yachts ${words.sms}. ${works}`,
    };
  },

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

  // Tells the person their own two-factor changed, so a change by someone else signed in as them doesn't go unnoticed.
  "auth.two_factor_notice": (d: TemplateData["auth.two_factor_notice"]): Built => {
    const notice = twoFactorNotice(d);
    return {
      email: accountEmail({
        name: d.name,
        subject: `${notice.subject} — KOS Yachts`,
        previewText: notice.lead,
        lead: notice.lead,
        button: null,
        footnote: "Wasn't you? Someone may be signed in as you. Tell the team right away.",
      }),
      sms: `KOS Yachts: ${notice.lead} Wasn't you? Tell the team right away.`,
    };
  },

  "owner.paid": (d: TemplateData["owner.paid"]): Built => {
    const how = PAID_HOW[d.method];
    const trips = d.payouts.length === 1 ? "1 charter" : `${d.payouts.length} charters`;
    const footnote =
      d.method === "STRIPE"
        ? "Bank deposits usually land in 1 to 2 business days. Your Stripe dashboard, linked from Earnings, shows each one."
        : d.method === "ZELLE"
          ? "Zelle usually arrives within minutes."
          : null;
    return {
      email: accountEmail({
        name: d.ownerName,
        subject: `KOS Yachts sent you ${money(d.totalCents)}`,
        previewText: `${money(d.totalCents)}${how} for ${trips}.`,
        lead: `KOS Yachts sent you ${money(d.totalCents)}${how} for ${trips}.`,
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
            amounts: true,
          },
        ],
      }),
      sms: `KOS Yachts: we sent you ${money(d.totalCents)}${how} for ${trips}.`,
    };
  },

  "owner.invite": (d: TemplateData["owner.invite"]): Built => {
    const as = d.role === "OWNER" ? "an owner" : "a manager";
    const what =
      d.role === "OWNER"
        ? "You'll see the boats, calendar, charters and earnings, and can invite your own team."
        : "You'll see the boats, calendar and charters.";
    const added = d.invitedBy
      ? `${d.invitedBy} added you as ${as} of ${d.accountName}`
      : `You've been added as ${as} of ${d.accountName}`;
    return {
      email: accountEmail({
        name: null,
        subject: `You're invited to ${d.accountName} on KOS Yachts`,
        previewText: `${added}.`,
        lead: `${added} in the KOS Yachts owner portal. ${what}`,
        button: { label: "Accept invite", url: d.acceptUrl },
        footnote: `This link works until ${teamTime(d.expiresAt)}, with this email address only. If you weren't expecting it, you can ignore this email.`,
      }),
      sms: `KOS Yachts: you're invited to ${d.accountName}${d.invitedBy ? ` by ${d.invitedBy}` : ""}. Accept: ${d.acceptUrl}`,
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
        subject: `${d.boatName}'s insurance expires ${shortDate(d.expiry)}`,
        previewText: "Send us the renewed policy so the boat stays bookable.",
        lead: `The insurance on ${d.boatName} expires on ${date}. Please send us the renewed policy before then: a boat with expired insurance can't be booked.`,
        button: d.boatUrl ? { label: "Open your boat", url: d.boatUrl } : null,
        footnote: "Already renewed? Reply to this email with the new policy.",
      }),
      sms: `KOS Yachts: the insurance on ${d.boatName} expires ${date}. Please send us the renewed policy.`,
    };
  },

  "owner.monthly_statement": (d: TemplateData["owner.monthly_statement"]): Built => {
    const month = monthLabel(d.month);
    // Sent on the 1st for the month before, so never "this month".
    const inMonth = `in ${monthName(d.month)}`;
    const charters: DraftBlock[] =
      d.trips.length > 0
        ? [
            {
              kind: "rows",
              title: "Charters",
              rows: d.trips.map(payoutRow),
              amounts: true,
            },
          ]
        : [];
    const payouts: DraftBlock[] =
      d.payouts.length > 0
        ? [{ kind: "rows", title: "Payouts", rows: d.payouts.map(payoutRow), amounts: true }]
        : [];
    return {
      email: accountEmail({
        name: d.ownerName,
        subject: `Your KOS Yachts statement for ${month}`,
        previewText: `${month}: ${money(d.ownerPayCents)} owner pay, ${money(d.paidCents)} paid.`,
        lead:
          d.trips.length > 0
            ? `Here's your statement for ${month}: the charters on your boats, your pay for them, and what KOS Yachts sent you.`
            : `Here's your statement for ${month}. There were no charters on your boats ${inMonth}.`,
        button: d.earningsUrl ? { label: "See your earnings", url: d.earningsUrl } : null,
        footnote: "Something look wrong? Reply to this email and we'll look into it.",
        extra: [
          ...charters,
          {
            kind: "rows",
            title: "Summary",
            rows: [
              { label: "Your pay", value: money(d.ownerPayCents) },
              // Payouts by the day they were sent, which may be for earlier charters.
              { label: `Paid to you ${inMonth}`, value: money(d.paidCents) },
              { label: "Still owed", value: money(d.owedCents), strong: d.owedCents > 0 },
            ],
            amounts: true,
          },
          ...payouts,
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
  [K in keyof TemplateData as K extends `guest.${string}` | `captain.${string}` | OwnerCharterTemplate
    ? never
    : K]: (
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
