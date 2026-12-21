import * as z from "zod";
import { emailSchema, nameSchema, phoneSchema } from "@/shared/lib/validation/common";
import { ASSIGNABLE_ROLES, DEPARTMENT_STANDS_ALONE, departmentClash } from "./user-roles.constants";

/**
 * What an admin sets on a person. Their bio, city and photo are theirs to
 * edit (profile settings); captain and crew come from the promote flows;
 * verification comes from the person proving their email or phone.
 */

/**
 * Admin, super admin, Operations, Finance, Marketing, broker (a person's
 * Access row). Captain and crew are granted through their own flows. Admins
 * never earn commission, so one login is the team's or a broker, not both.
 * A department role (Operations, Finance, Marketing) stands alone: one per
 * login, never with Admin, Super admin or Broker (departmentClash).
 */
export const assignableRolesSchema = z
  .array(z.enum(ASSIGNABLE_ROLES))
  .refine((roles) => !roles.includes("superadmin") || roles.includes("admin"), {
    message: "A super admin is an admin too: pick Admin as well.",
  })
  .refine((roles) => !roles.includes("broker") || !roles.includes("admin"), {
    message: "Admins don't earn commission: pick Admin or Broker, not both.",
  })
  .refine((roles) => !departmentClash(roles), { message: DEPARTMENT_STANDS_ALONE });

/**
 * Add person: staff get Admin, Super admin, Operations, Finance or
 * Marketing; captains and crew get none here. A broker is added through
 * Add person > Broker (addBroker), which takes their rate.
 */
export const createUserSchema = z.object({
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema,
  phoneNumber: phoneSchema,
  roles: assignableRolesSchema
    .refine((roles) => !roles.includes("broker"), {
      message: "Add a broker with Add person > Broker, which takes their rate.",
    })
    .default([]),
});

/** One row of the person's page at a time: their name, email or phone. */
export const updateUserDetailsSchema = z
  .object({
    firstName: nameSchema,
    lastName: nameSchema,
    email: emailSchema,
    phoneNumber: phoneSchema,
  })
  .partial();

export type CreateUserInput = z.input<typeof createUserSchema>;
export type CreateUserData = z.output<typeof createUserSchema>;
export type UpdateUserDetailsInput = z.infer<typeof updateUserDetailsSchema>;
