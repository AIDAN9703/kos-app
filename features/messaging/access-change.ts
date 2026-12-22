import { formatInTimeZone } from "date-fns-tz";
import {
  ASSIGNABLE_ROLE_LABELS,
  ASSIGNABLE_ROLES,
  isTeamLogin,
  teamAccessOf,
} from "@/features/users/user-roles.constants";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import type { Role } from "@/shared/lib/auth/permissions";
import type { TeamAlert } from "./alerts";
import { KOS_CONTACT_PHONE } from "./templates/draft";

/**
 * A change to a staff or broker login's access, and the email every super
 * admin gets about it (access-alerts.ts), so a change made from a stolen
 * session is seen by the other founder. It says who did it, to whom, what
 * changed and when, and carries no amounts. It is a team alert
 * ("team.alert"), so it renders like every other. Pure.
 */

/** What happened to the login. */
export type AccessChangeKind =
  /** A new login made with access: Invite member, Add person > Broker. */
  | "invited"
  /** Its workspace level or Broker given, changed or taken away. */
  | "access"
  /** Withdraw: the invite's login deleted. */
  | "invite_withdrawn"
  /** The email it signs in with. */
  | "email"
  | "deactivated"
  | "reactivated"
  | "deleted";

export interface AccessChange {
  kind: AccessChangeKind;
  /** The login, as it was before the change (an email change: its old address). */
  person: { id: string; name: string; email: string };
  /** Who made the change. */
  by: { name: string; email: string };
  /** Its roles before and after: the same when only its email or state changed, none after a delete. */
  before: readonly Role[];
  after: readonly Role[];
  /** An email change: the address it signs in with now. */
  newEmail?: string | null;
  /**
   * An email change: the old address was confirmed (a code or a link to it
   * worked). Only then is it warned (oldAddressAlert): an address never
   * proven to be theirs, such as a typo fixed after an invite, could be a
   * stranger's, and the warning names the new address.
   */
  oldEmailConfirmed?: boolean;
  at: Date;
}

/** The team.alert kind these emails carry. */
export const ACCESS_ALERT_KIND = "access_changed";

/** Every one of these emails' message rows is keyed `team:access_changed:<login id>:…`. */
export const ACCESS_ALERT_KEY = `team:${ACCESS_ALERT_KIND}`;

/**
 * A login's access in a word or two: its workspace level, Broker, both on
 * an older login ("Admin and Broker"), or "No access".
 */
export function accessWords(roles: readonly Role[]): string {
  const level = teamAccessOf(roles);
  const words = [
    level ? ASSIGNABLE_ROLE_LABELS[level].label : null,
    roles.includes("broker") ? ASSIGNABLE_ROLE_LABELS.broker.label : null,
  ].filter((w): w is string => w !== null);
  return words.length > 0 ? words.join(" and ") : "No access";
}

const assignable = (roles: readonly Role[]) =>
  [...new Set(roles)].filter((r) => (ASSIGNABLE_ROLES as readonly Role[]).includes(r)).sort();

/**
 * Whether the super admins hear about this change: it's a staff or broker
 * login's (before or after), and something changed. A level or Broker saved
 * again, or an email saved in other capitals, isn't a change.
 */
export function needsAccessAlert(c: Omit<AccessChange, "by" | "at">): boolean {
  if (!isTeamLogin(c.before) && !isTeamLogin(c.after)) return false;
  if (c.kind === "access") return assignable(c.before).join() !== assignable(c.after).join();
  if (c.kind === "email") {
    const now = c.newEmail?.trim().toLowerCase();
    return Boolean(now) && now !== c.person.email.trim().toLowerCase();
  }
  return true;
}

/** "Tue, Dec 22 at 3:05 PM EST", on the team's clock. */
export function accessChangedAt(at: Date): string {
  return formatInTimeZone(at, TEAM_TIMEZONE, "EEE, MMM d 'at' h:mm a zzz");
}

/** "Dana Reyes (dana@example.com)", or the address alone when the name is it or empty. */
const named = (p: { name: string; email: string }) => {
  const name = p.name.trim();
  return name && name.toLowerCase() !== p.email.toLowerCase() ? `${name} (${p.email})` : p.email;
};

/** The subject's few words and the heading, by what happened. */
function headline(c: AccessChange): { subject: string; heading: string } {
  const who = c.person.name.trim() || c.person.email;
  const by = c.by.name.trim() || c.by.email;
  const was = accessWords(c.before);
  const now = accessWords(c.after);
  switch (c.kind) {
    case "invited":
      return { subject: `${who} invited as ${now}`, heading: `${by} invited ${who} as ${now}` };
    case "access":
      if (was === "No access") {
        return { subject: `${who} given ${now}`, heading: `${by} gave ${who} ${now} access` };
      }
      if (now === "No access") {
        return {
          subject: `${who}'s ${was} access taken away`,
          heading: `${by} took away ${who}'s ${was} access`,
        };
      }
      // No arrow in a subject: a team alert's text is its subject, in the GSM alphabet.
      return {
        subject: `${who} changed from ${was} to ${now}`,
        heading: `${by} changed ${who} from ${was} to ${now}`,
      };
    case "invite_withdrawn":
      return { subject: `${who}'s invite withdrawn`, heading: `${by} withdrew ${who}'s invite` };
    case "email":
      return {
        subject: `${who}'s sign-in email changed`,
        heading: `${by} changed the email ${who} signs in with`,
      };
    case "deactivated":
      return { subject: `${who} deactivated`, heading: `${by} deactivated ${who}` };
    case "reactivated":
      return { subject: `${who} reactivated`, heading: `${by} reactivated ${who}` };
    case "deleted":
      return { subject: `${who}'s login deleted`, heading: `${by} deleted ${who}'s login` };
  }
}

/**
 * The super admins' email: who did it, to whom, their access before and
 * after (with the email it signs in with, on an email change), when, and a
 * link to Settings > Workspace members (`link`, absolute).
 */
export function accessAlert(c: AccessChange, link: string): TeamAlert {
  const { subject, heading } = headline(c);
  const was = accessWords(c.before);
  const now = accessWords(c.after);
  return {
    kind: ACCESS_ALERT_KIND,
    subject: `Access change: ${subject}`,
    heading,
    lines: [
      { label: "Person", value: named(c.person) },
      { label: "Access", value: was === now ? now : `${was} → ${now}` },
      {
        label: "Signs in with",
        value: c.kind === "email" && c.newEmail ? `${c.person.email} → ${c.newEmail}` : null,
      },
      { label: "By", value: named(c.by) },
      { label: "When", value: accessChangedAt(c.at) },
    ],
    note: "Every super admin gets this email when a staff or broker login's access changes. Didn't expect it? Check Workspace members and talk to the other super admins right away.",
    link,
  };
}

/**
 * On an email change, the login's old address hears too, so a takeover that
 * starts by moving someone's sign-in email is still seen. No link, and
 * "KOS Yachts" over the heading, not "KOS admin": it may be a broker's, who
 * can't open the admin.
 */
export function oldAddressAlert(c: AccessChange): TeamAlert {
  return {
    kind: ACCESS_ALERT_KIND,
    eyebrow: "KOS Yachts",
    subject: "Your KOS Yachts sign-in email was changed",
    heading: "The email your KOS Yachts login signs in with was changed",
    lines: [
      { label: "Signs in with now", value: c.newEmail ?? null },
      { label: "Was", value: c.person.email },
      { label: "By", value: c.by.name.trim() || c.by.email },
      { label: "When", value: accessChangedAt(c.at) },
    ],
    note: `This address no longer signs you in. If you didn't expect this, call KOS Yachts right away at ${KOS_CONTACT_PHONE}.`,
  };
}
