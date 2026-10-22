import { relations } from 'drizzle-orm';
import { legacyPayments } from '../tables/legacyPayments.table';

/**
 * Legacy payments relations (`legacy_payment`, dropped in 0088).
 *
 * The table is polymorphic (payable_type + payable_id). Drizzle doesn't support
 * polymorphic relations, so lookups happen in application code: payable_type
 * 'BOOKING' means payable_id is a booking id.
 */
export const legacyPaymentsRelations = relations(legacyPayments, ({ }) => ({
  // Polymorphic relations are handled in application code
  // based on payable_type discriminator
}));
