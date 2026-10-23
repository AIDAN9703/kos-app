/**
 * Row and enum types inferred from the database schema — the one source of
 * truth for what a table holds. Feature types narrow these (Pick/Omit) to
 * what each screen needs.
 */

import { users, boats, captainProfiles, crewProfiles } from "./schema/tables";
import {
  userStatusEnum,
  captainStatusEnum,
  crewStatusEnum,
  notificationPreferenceEnum,
} from "./schema/enums";

// ========================================
// USERS
// ========================================

export type User = typeof users.$inferSelect;
export type UserStatus = (typeof userStatusEnum.enumValues)[number];

// ========================================
// BOATS
// ========================================

export type Boat = typeof boats.$inferSelect;
export type NewBoat = typeof boats.$inferInsert;

// ========================================
// PROFILES (captain, crew, owner)
// ========================================

export type CaptainProfile = typeof captainProfiles.$inferSelect;
export type CaptainStatus = (typeof captainStatusEnum.enumValues)[number];
export type CrewProfile = typeof crewProfiles.$inferSelect;
export type CrewStatus = (typeof crewStatusEnum.enumValues)[number];

// ========================================
// NOTIFICATIONS
// ========================================

export type NotificationPreference = (typeof notificationPreferenceEnum.enumValues)[number];
