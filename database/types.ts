/**
 * Row and enum types inferred from the database schema — the one source of
 * truth for what a table holds. Feature types narrow these (Pick/Omit) to
 * what each screen needs.
 */

import { captainStatusEnum, crewStatusEnum } from "./schema/enums";

// ========================================
// PROFILES (captain, crew)
// ========================================

export type CaptainStatus = (typeof captainStatusEnum.enumValues)[number];
export type CrewStatus = (typeof crewStatusEnum.enumValues)[number];
