import { boolean, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { ts } from "../columns";
import { users } from "./users.table";

/** Better Auth's twoFactor plugin table (the 1.7.7 schema), model name "twoFactor": TOTP secret and backup codes. */
export const twoFactors = pgTable("two_factor", {
  id: uuid("id").defaultRandom().primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  verified: boolean("verified").notNull().default(true),
  failedVerificationCount: integer("failed_verification_count").notNull().default(0),
  lockedUntil: ts("locked_until"),
}, (t) => [index("two_factor_user_idx").on(t.userId), index("two_factor_secret_idx").on(t.secret)]);
