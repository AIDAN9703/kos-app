import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { PAYMENT_STATUSES } from "@/shared/domain/values";
import { cents, oneOf, ts } from "../columns";
import { trips } from "./trips.table";

/**
 * A trip's money as shared/money works it out, kept so reports and lists can add trips up in
 * SQL: the day-free fields of tripMoney, tripEconomics with no broker rate, and when it sails.
 * Written only by refreshTripFigures (features/money/queries/trip-figures.writes.ts). A row is
 * current when trip.figures_stale_at is null and rules_version is FIGURES_VERSION. Nothing that
 * moves money reads it: payments, payouts and commissions load the trip's facts under its lock.
 */
export const tripFigures = pgTable(
  "trip_figures",
  {
    tripId: uuid("trip_id").primaryKey().references(() => trips.id, { onDelete: "cascade" }),
    rulesVersion: integer("rules_version").notNull(),          // FIGURES_VERSION when it was worked out
    computedAt: ts("computed_at").defaultNow().notNull(),      // when these figures last changed
    // when it sails
    timezone: text("timezone").notNull(),                      // the zone due_on and sails_on were cut in
    firstStartAt: ts("first_start_at"),                        // boats still on the trip; null when none is
    lastEndAt: ts("last_end_at"),                              // the same boats
    sailsOn: date("sails_on", { mode: "string" }),             // reports' day: those boats, else any boat; null with no boat row
    // moneyStanding(facts): the guest's side
    totalCents: cents("total_cents").notNull(),
    feeCents: cents("fee_cents").notNull(),                    // the SERVICE_FEE lines; 0 once the fee goes
    receivedCents: cents("received_cents").notNull(),
    refundedCents: cents("refunded_cents").notNull(),
    paidCents: cents("paid_cents").notNull(),
    keptCents: cents("kept_cents").notNull(),                  // paid less refunds on their way (keptCents)
    clearingCents: cents("clearing_cents").notNull(),
    balanceCents: cents("balance_cents").notNull(),
    refundDueCents: cents("refund_due_cents").notNull(),
    depositCents: cents("deposit_cents").notNull(),
    dueDate: date("due_on", { mode: "string" }),
    status: text("payment_status", { enum: PAYMENT_STATUSES }).notNull(),
    disputed: boolean("disputed").notNull(),
    // tripEconomics(facts): KOS's side
    grossCents: cents("gross_cents").notNull(),                // the total; what was kept when Cancelled; 0 when Lost
    taxCents: cents("tax_cents").notNull(),
    ownerPayCents: cents("owner_pay_cents").notNull(),
    captainCostCents: cents("captain_cost_cents").notNull(),
    addOnCostCents: cents("add_on_cost_cents").notNull(),
    tripCostCents: cents("trip_cost_cents").notNull(),
    kosKeepsCents: cents("kos_keeps_cents").notNull(),
    commissionCents: cents("commission_cents").notNull(),      // recorded rows only, never a rate estimate
    commissionEstimated: boolean("commission_estimated").notNull(),
    stripeFeesCents: cents("stripe_fees_cents").notNull(),
    kosNetCents: cents("kos_net_cents").notNull(),
    isFleet: boolean("is_fleet").notNull(),                    // every counted boat is KOS's own
  },
  (t) => [
    index("trip_figures_sails_on_idx").on(t.sailsOn),
    index("trip_figures_owing_idx").on(t.tripId).where(sql`${t.balanceCents} > 0`),
    check("trip_figures_payment_status_valid", oneOf(t.status, PAYMENT_STATUSES)),
  ]
);
