// Export all relations

// Core relations
export * from "./boats.relations";
export * from "./users.relations";
export * from "./captainProfiles.relations";
export * from "./crewProfiles.relations";
export * from "./ownerAccounts.relations";

// Booking relations
export * from "./bookingGroups.relations";
export * from "./bookings.relations";
export * from "./bookingPricing.relations";
export * from "./bookingStatusHistory.relations";
export * from "./bookingEvents.relations";
export * from "./bookingOps.relations";
export * from "./bookingCrew.relations";
export * from "./bookingExpenseLines.relations";

// Payment relations (the old model; dropped in 0088)
export * from "./legacyPayments.relations";
export * from "./legacyOwnerPayouts.relations";

// The rebuild: trips and what hangs off them
export * from "./regions.relations";
export * from "./customers.relations";
export * from "./brokers.relations";
export * from "./inquiries.relations";
export * from "./trips.relations";
export * from "./tripBoats.relations";
export * from "./tripBoatCrew.relations";
export * from "./tripLines.relations";
export * from "./tripCosts.relations";
export * from "./payments.relations";
export * from "./refunds.relations";
export * from "./disputes.relations";
export * from "./ownerPayouts.relations";
export * from "./commissions.relations";
export * from "./busyTimes.relations";
export * from "./boatRates.relations";
export * from "./events.relations";
export * from "./messages.relations";
export * from "./legacyQuoteLinks.relations";
export * from "./twoFactors.relations";

// Other relations
export * from "./reviews.relations";
export * from "./boatCatalog.relations";
export * from "./boatPricingTiers.relations";
export * from "./boatBlocking.relations";
export * from "./boatExternalCalendar.relations";
export * from "./addOns.relations";
export * from "./boatAddOns.relations";
