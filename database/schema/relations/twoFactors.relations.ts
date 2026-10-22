import { relations } from "drizzle-orm";
import { twoFactors } from "../tables/twoFactors.table";
import { users } from "../tables/users.table";

export const twoFactorsRelations = relations(twoFactors, ({ one }) => ({
  user: one(users, {
    fields: [twoFactors.userId],
    references: [users.id],
  }),
}));
