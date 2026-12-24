// Core tables
export * from "./boats.table";
export * from "./users.table";
export * from "./auth.table";
export * from "./captainProfiles.table";
export * from "./crewProfiles.table";
export * from "./ownerAccounts.table";

// Stripe's webhook log
export * from "./stripeEvents.table";

// The rebuild: trips and what hangs off them (docs/SCHEMA.md §3)
export * from "./regions.table";
export * from "./customers.table";
export * from "./brokers.table";
export * from "./inquiries.table";
export * from "./offers.table";
export * from "./trips.table";
export * from "./tripBoats.table";
export * from "./tripBoatCrew.table";
export * from "./tripLines.table";
export * from "./tripCosts.table";
export * from "./tripFigures.table";
export * from "./payments.table";
export * from "./refunds.table";
export * from "./disputes.table";
export * from "./ownerPayouts.table";
export * from "./commissions.table";
export * from "./companyEntries.table";
export * from "./companyRecurrings.table";
export * from "./busyTimes.table";
export * from "./boatRates.table";
export * from "./events.table";
export * from "./messages.table";
export * from "./jobRuns.table";
export * from "./legacyQuoteLinks.table";

// Other tables
export * from "./blogPosts.table";
export * from "./boatMakes.table";
export * from "./boatModels.table";
export * from "./boatExternalCalendar.table";
export * from "./boatExternalCalendarEvent.table";
export * from "./addOns.table";
export * from "./boatAddOns.table";
export * from "./appSettings.table";
export * from "./inboundEmails.table";
export * from "./marketing.table";
export * from "./socialPosts.table";
export * from "./socialShares.table";
export * from "./ideas.table";
export * from "./aiUse.table";
export * from "./chat.table";
