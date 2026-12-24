import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { AI_FEATURES, AI_OUTCOMES } from "@/shared/domain/values";
import { createdAt, pk, ts } from "../columns";
import { users } from "./users.table";

const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

/**
 * One request to the AI: who asked, for what, and what it used. It's what the daily limits count,
 * and roughly what was spent: a step or a try that was stopped or timed out has no tokens. Never
 * what was asked or answered.
 */
export const aiUses = pgTable("ai_use", {
  id: pk(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  feature: text("feature", { enum: AI_FEATURES }).notNull(),
  model: text("model").notNull(),
  /** STARTED until it's over; one left at STARTED counts as used. */
  outcome: text("outcome", { enum: AI_OUTCOMES }).notNull().default("STARTED"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  cachedTokens: integer("cached_tokens").notNull().default(0),
  createdAt: createdAt(),
  finishedAt: ts("finished_at"),
}, (t) => [
  check("ai_use_feature", sql`${t.feature} IN (${oneOf(AI_FEATURES)})`),
  check("ai_use_outcome", sql`${t.outcome} IN (${oneOf(AI_OUTCOMES)})`),
  check("ai_use_tokens", sql`${t.inputTokens} >= 0 AND ${t.outputTokens} >= 0 AND ${t.cachedTokens} >= 0`),
  index("ai_use_created_idx").on(t.createdAt),
  index("ai_use_user_idx").on(t.userId, t.createdAt),
]);
