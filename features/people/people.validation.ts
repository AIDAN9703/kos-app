import { z } from "zod";
import { PEOPLE_FILTERS, PEOPLE_PILLS } from "./domain/people";

/** The Directory list's filters, as the page reads them from the URL. */
export const peopleListSchema = z.object({
  text: z.string().trim().max(200).optional(),
  pill: z.enum(PEOPLE_PILLS).nullable().default(null),
  only: z.array(z.enum(PEOPLE_FILTERS)).max(PEOPLE_FILTERS.length).default([]),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** One person's guest record, by id, and what to unsubscribe them from. */
export const unsubscribePersonSchema = z.object({
  customerId: z.string().guid("That person's id isn't valid."),
  from: z.enum(["MARKETING_EMAIL", "SMS_MARKETING"]),
});
export type UnsubscribeFrom = z.infer<typeof unsubscribePersonSchema>["from"];

/** Add person, guest: a customer with no login (rule 2.1). */
export const newGuestSchema = z.object({
  name: z.string().trim().min(1, "Give their name.").max(200),
  email: z
    .string()
    .trim()
    .max(320)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "That email isn't valid.")
    .optional(),
  phone: z.string().trim().max(40).optional(),
});
