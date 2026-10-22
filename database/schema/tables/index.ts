// Core tables
export * from "./boats.table";
export * from "./users.table";
export * from "./auth.table";
export * from "./captainProfiles.table";
export * from "./crewProfiles.table";
export * from "./ownerAccounts.table";
export * from "./legacyOwnerPayouts.table"; // the old model; dropped in 0088

// Booking tables
export * from "./bookingGroups.table";
export * from "./bookings.table";
export * from "./bookingPricing.table";
export * from "./bookingStatusHistory.table";
export * from "./bookingEvents.table";
export * from "./bookingOps.table";
export * from "./bookingCrew.table";
export * from "./bookingExpenseLines.table";

// Payment tables
export * from "./legacyPayments.table"; // the old model; dropped in 0088
export * from "./stripeEvents.table";

// The rebuild: trips and what hangs off them (docs/SCHEMA.md §3)
export * from "./regions.table";
export * from "./customers.table";
export * from "./brokers.table";
export * from "./inquiries.table";
export * from "./trips.table";
export * from "./tripBoats.table";
export * from "./tripBoatCrew.table";
export * from "./tripLines.table";
export * from "./tripCosts.table";
export * from "./payments.table";
export * from "./refunds.table";
export * from "./disputes.table";
export * from "./ownerPayouts.table";
export * from "./commissions.table";
export * from "./busyTimes.table";
export * from "./boatRates.table";
export * from "./events.table";
export * from "./messages.table";
export * from "./jobRuns.table";
export * from "./legacyQuoteLinks.table";
export * from "./twoFactors.table";

// Other tables
export * from "./reviews.table";
export * from "./blogPosts.table";
export * from "./boatMakes.table";
export * from "./boatModels.table";
export * from "./boatPricingTiers.table";
export * from "./boatBlocking.table";
export * from "./boatExternalCalendar.table";
export * from "./boatExternalCalendarEvent.table";
export * from "./addOns.table";
export * from "./boatAddOns.table";
export * from "./appSettings.table";
export * from "./inboundEmails.table";
export * from "./marketing.table";
