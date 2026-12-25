/** Every event type the new code writes to `event.type` (ARCHITECTURE section 6). */
export const EVENT_TYPES = {
  TRIP_CREATED: "trip.created",
  STAGE_CHANGED: "trip.stage_changed",
  DETAILS_CHANGED: "trip.details_changed",
  RESCHEDULED: "trip.rescheduled",
  BOAT_ADDED: "trip.boat_added",
  BOAT_SWAPPED: "trip.boat_swapped",
  BOAT_DROPPED: "trip.boat_dropped",
  PRICED: "trip.priced",
  QUOTE_SENT: "trip.quote_sent",
  BALANCE_LINK_SENT: "trip.balance_link_sent",
  HOLD_EXTENDED: "trip.hold_extended",
  HOLD_EXPIRED: "trip.hold_expired",
  PAY_LATER_SET: "trip.pay_later_set",
  SCHEDULE_CHANGED: "trip.schedule_changed",
  OWNER_CONFIRMED: "trip.owner_confirmed",
  /** Owner confirmation (PORTALS 7): an ask, a no, no answer by the deadline, a late yes too late. */
  OWNER_ASKED: "trip.owner_asked",
  OWNER_DECLINED: "trip.owner_declined",
  OWNER_NO_ANSWER: "trip.owner_no_answer",
  OWNER_DATE_TAKEN: "trip.owner_date_taken",
  /** The owner was told about a booking, a change or a cancel. */
  OWNER_TOLD: "trip.owner_told",
  /** "Problem with this charter? Tell KOS" from the owner's charter page. */
  OWNER_REPORTED_PROBLEM: "trip.owner_reported_problem",
  CAPTAIN_ASSIGNED: "trip.captain_assigned",
  CREW_CHANGED: "trip.crew_changed",
  OWNER_PAY_SET: "trip.owner_pay_set",
  COSTS_CHANGED: "trip.costs_changed",
  CLAIMED: "trip.claimed",
  ASSIGNED: "trip.assigned",
  IMPORT_CLASH: "trip.import_clash",
  SLOT_TAKEN: "trip.slot_taken",
  MIGRATED: "trip.migrated",
  NOTE_ADDED: "note.added",
  CONTACT_LOGGED: "contact.logged",
  /** A guest or an owner texted the KOS number (recordInboundText). */
  CONTACT_RECEIVED: "contact.received",
  CHECKOUT_STARTED: "payment.checkout_started",
  /** The guest opened the payment page and never paid: it closed by itself. */
  CHECKOUT_EXPIRED: "payment.checkout_expired",
  PAYMENT_RECEIVED: "payment.received",
  PAYMENT_CLEARING: "payment.clearing",
  PAYMENT_FAILED: "payment.failed",
  PAYMENT_RECORDED: "payment.recorded",
  PAYMENT_CORRECTED: "payment.corrected",
  PAYMENT_ON_CLOSED_TRIP: "payment.on_closed_trip",
  REFUND_ISSUED: "refund.issued",
  REFUND_SYNCED: "refund.synced",
  REFUND_FAILED: "refund.failed",
  REFUND_CREDIT_SET: "refund.credit_set",
  DISPUTE_OPENED: "dispute.opened",
  DISPUTE_UPDATED: "dispute.updated",
  DISPUTE_CLOSED: "dispute.closed",
  PAYOUT_SPLIT: "owner_payout.split",
  PAYOUT_MADE_UP: "owner_payout.made_up",
  PAYOUT_RELEASED: "owner_payout.released",
  PAYOUT_REVERSED: "owner_payout.reversed",
  PAYOUT_RECORDED: "owner_payout.recorded",
  PAYOUT_VOIDED: "owner_payout.voided",
  PAYOUT_FAILED: "owner_payout.failed",
  /** A super admin released a trip boat's owner pay: the daily run may now pay it (B37). */
  PAY_RELEASED: "owner_payout.pay_released",
  /** An owner account's Zelle contact or payout method changed (before/after, and who). */
  PAYOUT_DETAILS_CHANGED: "owner_account.payout_details_changed",
  /** A super admin approved the owner's Zelle and bank as they stand (B39). */
  PAYOUT_ACCOUNT_APPROVED: "owner_account.payout_account_approved",
  /**
   * The KOS team changed an owner's team: invited someone (email, role), changed a member's
   * role (before/after), took someone out (their role before), or a KOS team login joined one.
   * On the owner, with who did it.
   */
  OWNER_MEMBER_INVITED: "owner_account.member_invited",
  OWNER_MEMBER_ROLE_CHANGED: "owner_account.member_role_changed",
  OWNER_MEMBER_REMOVED: "owner_account.member_removed",
  OWNER_MEMBER_JOINED: "owner_account.member_joined",
  /**
   * The KOS team changed an owner's contact email or phone (before/after): while nobody is in
   * the Owner role, the contact gets the owner's pay emails and texts.
   */
  OWNER_CONTACT_CHANGED: "owner_account.contact_changed",
  /** A broker's commission was written at booking, locked, cancelled or worked out again (PORTALS 12.3). */
  COMMISSION_COMPUTED: "commission.computed",
  COMMISSION_PAID: "commission.paid",
  INQUIRY_RECEIVED: "inquiry.received",
  INQUIRY_CLAIMED: "inquiry.claimed",
  INQUIRY_ASSIGNED: "inquiry.assigned",
  INQUIRY_REPLIED: "inquiry.replied",
  INQUIRY_CLOSED: "inquiry.closed",
  INQUIRY_REOPENED: "inquiry.reopened",
  INQUIRY_CONVERTED: "inquiry.converted",
  CUSTOMER_LINKED: "customer.linked",
  CUSTOMER_UPDATED: "customer.updated",
  /**
   * The mailing-list record that held a guest's email became part of the guest's own record
   * (rule 14.2), and is gone. Its list and marketing answer in data.
   */
  CUSTOMER_LIST_RECORD_JOINED: "customer.list_record_joined",
  /** The guest became a broker's client, moved to another broker, or became KOS's (before/after brokerId). */
  CUSTOMER_BROKER_SET: "customer.broker_set",
  /** Their confirmed login email wasn't copied: another customer already has it (staff sort it out). */
  CUSTOMER_EMAIL_CLASH: "customer.email_clash",
  CONSENT_CHANGED: "customer.consent_changed",
  BOAT_RATES_CHANGED: "boat.rates_changed",
  BOAT_OWNER_RATES_CHANGED: "boat.owner_rates_changed",
  BOAT_OWNER_LISTING_CHANGED: "boat.owner_listing_changed",
  BOAT_SETTINGS_CHANGED: "boat.settings_changed",
  BOAT_BLOCKED: "boat.blocked",
  BOAT_UNBLOCKED: "boat.unblocked",
  BOAT_OWNER_MOVED: "boat.owner_moved",
  ROLES_CHANGED: "user.roles_changed",
  /** Staff deactivated a login (signed out everywhere, can't sign in) or reactivated it. */
  USER_DEACTIVATED: "user.deactivated",
  USER_REACTIVATED: "user.reactivated",
  /** Staff changed a login's email, phone or name (the person page). */
  LOGIN_DETAILS_CHANGED: "user.details_changed",
  /** A broker's rate, team, contact or notes changed (data.brokerId: the broker's timeline). */
  BROKER_CHANGED: "broker.changed",
  /**
   * Staff deleted a person with no history: a guest record, a login, a broker record. On the
   * staff member who did it (the record is gone), with its name only (data.kind, ids, name).
   */
  PERSON_DELETED: "person.deleted",
  SETTINGS_CHANGED: "settings.changed",
  /** Other income or overhead (Money > Financials), on the super admin who entered it, ids in data. */
  COMPANY_ENTRY_ADDED: "company.entry_added",
  COMPANY_ENTRY_VOIDED: "company.entry_voided",
  COMPANY_RECURRING_CHANGED: "company.recurring_changed",
  /**
   * A marketing campaign was sent, scheduled, had its schedule cancelled, or (a draft) was
   * deleted. On the staff member who did it (campaigns have no event column), with the
   * campaign's id and name in data: the campaign page's "Sent by" reads them. Failed: Resend took
   * it and sent it to nobody; the hourly job writes it on whoever sent it.
   */
  CAMPAIGN_SENT: "campaign.sent",
  CAMPAIGN_SCHEDULED: "campaign.scheduled",
  CAMPAIGN_UNSCHEDULED: "campaign.unscheduled",
  CAMPAIGN_FAILED: "campaign.failed",
  CAMPAIGN_TEXT_CANCELLED: "campaign.text_cancelled",
  CAMPAIGN_DELETED: "campaign.deleted",
  /**
   * An offer (a code guests type) was made; or its name, dates, limit, guests or website switch
   * changed, it was turned off or on, or it was deleted (before/after). On the staff member who
   * did it (offers have no event column), with the offer's id and code in data.
   */
  OFFER_CREATED: "offer.created",
  OFFER_CHANGED: "offer.changed",
  /** People went on the mailing list from a file (how many, and which list) or by hand. */
  LIST_PEOPLE_ADDED: "marketing.people_added",
  /** Staff downloaded the mailing list: the filters and how many, never the addresses. */
  MAILING_LIST_EXPORTED: "marketing.list_exported",
  /** The sync put someone who said yes again back on Resend's list: that yes is used up. */
  MARKETING_RESUBSCRIBED: "marketing.resubscribed",
  /** The welcome email was turned on or off, or its offer changed (before/after, the code in data). */
  WELCOME_EMAIL_CHANGED: "marketing.welcome_changed",
  /** The brand voice Idea Studio writes in was changed (before/after). */
  BRAND_VOICE_CHANGED: "marketing.voice_changed",
} as const;

/**
 * A new type, or one only older rows carry (rendered through its summary):
 * the data migration's, and who brought a trip in, which brokers never see.
 */
export type EventType =
  | (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES]
  | `booking.${string}`
  | "legacy.status_changed"
  | "trip.brought_by_set";
