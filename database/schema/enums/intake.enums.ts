import { pgEnum } from "drizzle-orm/pg-core";

// Intake and timeline enums: the inquiry's time-of-day preference, the event log's
// contact method, and the inbound email's parse status. The booking enums went in 0088.

/** Fuzzy time-of-day preference for leads without an exact requested time. */
export const preferredTimeOfDayEnum = pgEnum("PreferredTimeOfDay", [
  "MORNING",
  "AFTERNOON",
  "EVENING",
  "FLEXIBLE",
]);

/** How a customer was reached (the event log's contact entries). */
export const contactMethodEnum = pgEnum("ContactMethod", [
  "EMAIL",
  "PHONE",
  "SMS",
  "IN_PERSON",
  "OTHER",
]);

/** Lifecycle of an ingested marketplace notification email. */
export const inboundEmailParseStatusEnum = pgEnum("InboundEmailParseStatus", [
  "PENDING",
  "PARSED",
  "FALLBACK_LLM",
  "FAILED",
  "IGNORED",
]);

export type PreferredTimeOfDay = (typeof preferredTimeOfDayEnum.enumValues)[number];
