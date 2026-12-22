import * as z from "zod";
import { emailSchema, nameSchema, phoneSchema } from "@/shared/lib/validation/common";
import {
  ASSIGNABLE_ROLES,
  DEPARTMENT_STANDS_ALONE,
  departmentClash,
  TEAM_ACCESS,
} from "./user-roles.constants";

/**
 * What an admin sets on a person. Their bio, city and photo are theirs to
 * edit (profile settings); captain and crew come from the promote flows;
 * verification comes from the person proving their email or phone.
 */

/**
 * Admin, super admin, Operations, Finance, Marketing, broker: the roles
 * Settings > Workspace members' doors and the Access row's Broker save, checked once
 * more here (inviteToTeam, setTeamAccess, setBrokerAccess). Captain and
 * crew are granted through their own flows. Admins never earn commission,
 * so one login is the team's or a broker, not both.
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
 * Add person > Captain or Crew: a login with no role yet, made captain or
 * crew when their profile is saved. It takes no roles: staff are invited
 * from Settings > Workspace members (inviteToTeamSchema), and a broker is added through
 * Add person > Broker (addBroker), which takes their rate.
 */
export const createUserSchema = z.object({
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema,
  phoneNumber: phoneSchema,
});

/** A team level as a door takes it (Settings > Workspace members): one of the five. */
export const teamAccessSchema = z.enum(TEAM_ACCESS, { error: "Pick what they can open." });

/**
 * Settings > Workspace members > Invite: who they are and the one level they get.
 * `existing`: the email already has a login, and the super admin said yes
 * to giving that login the level (the sheet's "Give access").
 */
export const inviteToTeamSchema = z.object({
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema,
  phoneNumber: phoneSchema,
  access: teamAccessSchema,
  existing: z.boolean().default(false),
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
export type InviteToTeamInput = z.input<typeof inviteToTeamSchema>;
export type UpdateUserDetailsInput = z.infer<typeof updateUserDetailsSchema>;
