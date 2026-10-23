import { relations } from "drizzle-orm";
import { users } from "../tables/users.table";
import { captainProfiles } from "../tables/captainProfiles.table";
import { crewProfiles } from "../tables/crewProfiles.table";
import { ownerAccountMembers } from "../tables/ownerAccounts.table";
import { reviews } from "../tables/reviews.table";
// Relations for users table
export const usersRelations = relations(users, ({ one, many }) => ({
  // Profile extensions (1:1)
  captainProfile: one(captainProfiles, {
    fields: [users.id],
    references: [captainProfiles.userId],
  }),
  crewProfile: one(crewProfiles, {
    fields: [users.id],
    references: [crewProfiles.userId],
  }),

  // Owner accounts this person belongs to
  ownerAccountMemberships: many(ownerAccountMembers),

  // Reviews
  reviewsAsReviewer: many(reviews, {
    relationName: "reviewerReviews",
  }),
  reviewsAsReviewed: many(reviews, {
    relationName: "reviewedUserReviews",
  }),
  reviewsAsCaptain: many(reviews, {
    relationName: "reviewedCaptainReviews",
  }),
}));
