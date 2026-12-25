import { WELCOME_WORDS } from "@/features/marketing/domain/welcome-email";
import type { TripEmailData } from "@/features/trips/trip-email.types";
import type { TripMoney } from "@/shared/money";
import { accessAlert, oldAddressAlert, type AccessChange } from "../access-change";
import type { CaptainTripSheet } from "./captain";
import type { OwnerCharterNote } from "./owner";
import type { TemplateData, TemplateName } from "./index";

/**
 * Sample payloads for every template, the render tests' fixtures. Each is plain
 * JSON, as the message row stores it. Pure.
 */

function sampleMoney(over: Partial<TripMoney> = {}): TripMoney {
  return {
    totalCents: 208_000,
    feeCents: 8_000,
    receivedCents: 104_000,
    refundedCents: 0,
    paidCents: 104_000,
    clearingCents: 0,
    balanceCents: 104_000,
    refundDueCents: 0,
    depositCents: 104_000,
    dueDate: "2026-10-30",
    requiredToReserveCents: 104_000,
    status: "DEPOSIT_PAID",
    overdue: false,
    disputed: false,
    options: [{ option: "BALANCE", amountCents: 104_000 }],
    ...over,
  };
}

const AZIMUT: TripEmailData["boats"][number] = {
  tripBoatId: "tb-1",
  name: "Azimut 60",
  localWhen: "Sat, Nov 7 · 10:00 AM – 2:00 PM EST",
  dockInfo: "Miami Beach Marina, slip 12",
  parkingInfo: "Garage on Alton Road, about $20 a day",
  pickupLocation: null,
  guestCount: 8,
};

export function sampleTrip(over: Partial<TripEmailData> = {}): TripEmailData {
  return {
    tripId: "trip-1",
    tripRef: "KOS-1042",
    customerName: "Maria Lopez",
    customerEmail: "maria@example.com",
    customerPhone: "+13055550100",
    tripUrl: "https://kos.test/profile/trips/trip-1",
    boats: [AZIMUT],
    lines: [
      { label: "Charter, 4 hours", amountCents: 200_000 },
      { label: "Service fee", amountCents: 8_000 },
    ],
    money: sampleMoney(),
    occasion: null,
    timezone: "America/New_York",
    ...over,
  };
}

/** A captain's sheet for one booked boat, with every optional line. */
export function sampleSheet(over: Partial<CaptainTripSheet> = {}): CaptainTripSheet {
  return {
    tripRef: "KOS-1047",
    tripBoatId: "tb-1",
    captainName: "Dan Ortiz",
    boatName: "Wavelength",
    startsAt: "2026-11-08T18:00:00.000Z",
    endsAt: "2026-11-09T00:00:00.000Z",
    localWhen: "Sun, Nov 8 · 1:00 PM – 7:00 PM EST",
    dock: "Miami Beach Marina, slip 12",
    pickup: "Bayside Marketplace, gate B",
    guestCount: 14,
    guestName: "Maria Alvarez",
    occasion: "Birthday",
    guestNotes: "Two guests don't swim; please have kids' life jackets ready.",
    booked: true,
    ...over,
  };
}

/** A two-boat party: a per-boat message picks its boat by trip boat id. */
export const PARTY_TRIP = sampleTrip({
  boats: [
    AZIMUT,
    {
      tripBoatId: "tb-2",
      name: "Pershing 70",
      localWhen: "Sat, Nov 7 · 11:00 AM – 3:00 PM EST",
      dockInfo: "Pier 5",
      parkingInfo: null,
      pickupLocation: "Bayside Marketplace, gate B",
      guestCount: 12,
    },
  ],
  lines: [
    { label: "Azimut 60, 4 hours", amountCents: 200_000 },
    { label: "Pershing 70, 4 hours", amountCents: 320_000 },
    { label: "Catering for 20", amountCents: 90_000 },
    { label: "Discount", amountCents: -20_000 },
    { label: "Service fee", amountCents: 23_600 },
  ],
  money: sampleMoney({ totalCents: 613_600, feeCents: 23_600 }),
  occasion: "Birthday",
});

/** A quote that isn't paid yet: the guest can pay the deposit or the full price. */
const UNPAID = sampleMoney({
  paidCents: 0,
  receivedCents: 0,
  balanceCents: 208_000,
  status: "UNPAID",
  options: [
    { option: "DEPOSIT", amountCents: 104_000 },
    { option: "FULL", amountCents: 208_000 },
  ],
});

const PAID_IN_FULL = sampleMoney({
  receivedCents: 208_000,
  paidCents: 208_000,
  balanceCents: 0,
  status: "PAID",
  options: [],
});

/** One charter as its owner reads it: Kismet, the spec's example (PORTALS 7.3). */
export function sampleCharter(over: Partial<OwnerCharterNote> = {}): OwnerCharterNote {
  return {
    ownerName: "Sam",
    tripRef: "KOS-1055",
    boatName: "Kismet",
    localWhen: "Sat, Nov 28 · 11:00 AM – 3:00 PM EST",
    shortWhen: "Sat Nov 28, 11 AM-3 PM EST",
    guestCount: 8,
    occasion: "Anniversary",
    place: "Miami Beach Marina",
    booked: false,
    guest: { name: "Maria Lopez", email: "maria@example.com", phone: "+1 (305) 555-0142" },
    guestPriceCents: 310_000,
    payCents: 240_000,
    url: "https://kos.test/o/x7KqAbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd",
    ...over,
  };
}

/** One payload per template. */
export const SAMPLES: { [K in TemplateName]: TemplateData[K] } = {
  "guest.inquiry_received": {
    name: "Maria Lopez",
    boatName: "Azimut 60",
    preferredDate: "2026-11-07",
    replyWithinHours: 24,
  },
  "guest.request_received": {
    trip: sampleTrip({ money: UNPAID }),
    hearBy: "2026-10-24T22:00:00.000Z",
  },
  "guest.request_declined": {
    trip: sampleTrip({ money: UNPAID }),
    boatName: "Kismet",
    day: "Nov 28",
  },
  "guest.trip_rescheduled": { trip: sampleTrip(), was: "Sat, Nov 7 · 9:00 AM – 1:00 PM EST" },
  "guest.trip_link": {
    trip: sampleTrip({ money: UNPAID }),
    holdExpiresAt: "2026-10-24T22:00:00.000Z",
    tripUrl: "https://kos.test/profile/trips/trip-1",
  },
  "guest.payment_receipt": {
    trip: sampleTrip(),
    receipt: {
      paidTodayCents: 104_000,
      paidTotalCents: 104_000,
      leftCents: 104_000,
      dueDate: "2026-10-30",
      status: "DEPOSIT_PAID",
      lines: [
        { label: "Charter, 4 hours", amountCents: 200_000 },
        { label: "Service fee", amountCents: 8_000 },
      ],
    },
  },
  "guest.payment_clearing": { trip: sampleTrip(), amountCents: 104_000 },
  "guest.payment_failed": { trip: sampleTrip(), amountCents: 104_000 },
  "guest.trip_confirmed": { trip: sampleTrip() },
  "guest.balance_changed": { trip: sampleTrip(), totalBeforeCents: 190_000 },
  "guest.balance_reminder": { trip: sampleTrip(), dueDate: "2026-10-30" },
  "guest.balance_due": { trip: sampleTrip(), dueDate: "2026-10-30" },
  "guest.trip_details": { trip: sampleTrip(), tripBoatId: "tb-1" },
  "guest.thank_you": { trip: sampleTrip(), reviewUrl: "https://g.page/kos/review" },
  "guest.trip_cancelled": { trip: sampleTrip(), reason: "WEATHER" },
  "guest.refund_issued": {
    trip: sampleTrip({
      money: sampleMoney({
        refundedCents: 50_000,
        paidCents: 54_000,
        balanceCents: 154_000,
        status: "PARTLY_REFUNDED",
        options: [{ option: "BALANCE", amountCents: 154_000 }],
      }),
    }),
    amountCents: 50_000,
    method: "CARD",
  },
  "guest.account_invite": {
    name: "Maria Lopez",
    email: "maria@example.com",
    signInUrl: "https://kos.test/sign-in",
    tripRef: "KOS-1042",
  },
  "guest.reply": {
    text: "Hi Maria, Kismet and Sundance are both free on the 7th for 10 guests.\n\nKismet is $3,026 all in for 4 hours. Want me to hold it?",
    tripRef: "KOS-1042",
  },
  "guest.new_message": {
    name: "Maria Lopez",
    tripRef: "KOS-1042",
    url: "https://kos.test/profile/messages/trip-1",
  },
  "guest.welcome": {
    firstName: "Robin",
    words: WELCOME_WORDS,
    offer: { code: "HOLIDAY", gives: "10% off the charter", bookBy: "Mon, Jan 4" },
    mailingAddress: "1 Test Dock\nMiami, FL 33101",
    unsubscribe: {
      page: "https://kos.test/unsubscribe/token",
      oneClick: "https://kos.test/api/unsubscribe/token",
    },
  },
  "guest.campaign_text": {
    text: "KOS Yachts: 10% off January charters.\nUse code HOLIDAY by Mon, Jan 4.\nhttps://www.kosyachts.com/offer/HOLIDAY\nReply STOP to opt out.",
  },
  "guest.offer_texts_on": {},
  "auth.sign_in_code": { code: "482913", expiresInMinutes: 10, purpose: "sign-in" },
  "auth.reset_password": {
    kind: "reset",
    name: "Maria",
    url: "https://kos.test/reset?token=abc",
  },
  "owner.paid": {
    ownerName: "Sam Rivera",
    method: "STRIPE",
    totalCents: 160_000,
    payouts: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-11-07", amountCents: 160_000 },
    ],
    earningsUrl: "https://kos.test/owner/earnings",
  },
  "owner.invite": {
    accountName: "Rivera Yachts",
    invitedBy: "Sam Rivera",
    role: "MANAGER",
    acceptUrl: "https://kos.test/owner-invite/tok",
    expiresAt: "2026-10-29T15:00:00.000Z",
  },
  "owner.insurance_expiring": {
    boatName: "Azimut 60",
    expiry: "2026-11-15",
    audience: "owner",
    boatUrl: "https://kos.test/owner/boats/boat-1",
  },
  "owner.monthly_statement": {
    ownerName: "Sam Rivera",
    month: "2026-10",
    trips: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-10-07", amountCents: 160_000 },
      { tripRef: "KOS-1051", boatName: "Azimut 60", tripDate: "2026-10-18", amountCents: 120_000 },
    ],
    ownerPayCents: 280_000,
    paidCents: 160_000,
    owedCents: 120_000,
    payouts: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-10-07", amountCents: 160_000 },
    ],
    earningsUrl: "https://kos.test/owner/earnings",
  },
  "captain.trip_assigned": { sheet: sampleSheet(), issuedAt: "2026-10-22T15:04:00.000Z" },
  "captain.trip_tomorrow": { sheet: sampleSheet() },
  "captain.trip_cancelled": { sheet: sampleSheet(), why: "CANCELLED" },
  "owner.confirm_request": { charter: sampleCharter(), answerBy: "Fri 2:15 PM EST", changed: null },
  "owner.confirm_reminder": {
    charter: sampleCharter(),
    answerBy: "Fri 2:15 PM EST",
    changed: null,
  },
  "owner.new_booking": { charter: sampleCharter({ booked: true }), answerBy: null },
  "owner.trip_cancelled": { charter: sampleCharter(), dropped: false, booked: true },
  "owner.answer_recorded": {
    charter: sampleCharter(),
    answer: "YES",
    via: "PHONE",
    recordedBy: "Ana",
    reason: null,
  },
  "owner.date_released": { charter: sampleCharter() },
  "owner.payout_details_changed": {
    ownerName: "Sam Rivera",
    accountName: "Bayview Yachts",
    changes: [{ label: "Zelle contact", was: "sam@example.com", now: "sam.r@example.com" }],
    when: "Fri, Oct 30 at 6:05 PM EDT",
    changedBy: "Sam Rivera",
    earningsUrl: "https://kos.test/owner/earnings",
  },
  // Team alerts carry no amounts: one about money says where to see the figures.
  "team.alert": {
    kind: "payment",
    subject: "Payment received: KOS-1042",
    heading: "Maria paid her deposit",
    lines: [
      { label: "Trip", value: "KOS-1042" },
      { label: "Guest", value: "Maria Lopez" },
      { label: "Empty", value: null },
    ],
    note: "Confirm the boat with the owner.",
    figures: "trip",
    link: "https://kos.test/admin/trips/trip-1",
    tripId: "trip-1",
  },
};

interface TemplateSample<K extends TemplateName = TemplateName> {
  /** What this payload shows, for a test name or a preview list. */
  label: string;
  name: K;
  data: TemplateData[K];
}

const sample = <K extends TemplateName>(
  name: K,
  label: string,
  data: TemplateData[K]
): TemplateSample => ({ name, label, data }) as TemplateSample;

/** A workspace level changed by a super admin (features/messaging/access-change.ts). */
const ACCESS_CHANGE: AccessChange = {
  kind: "access",
  person: { id: "user-1", name: "Dana Reyes", email: "dana@example.com" },
  by: { name: "Robin Diaz", email: "robin@example.com" },
  before: ["admin"],
  after: ["ops"],
  at: new Date("2026-12-22T20:05:00Z"),
};

/** The other shapes each template has to handle: parties, nothing left, nulls, every audience. */
export const VARIANTS: TemplateSample[] = [
  sample("guest.inquiry_received", "no boat or date", {
    name: "",
    boatName: null,
    preferredDate: null,
    replyWithinHours: 24,
  }),
  sample("guest.request_received", "a party, no owner to wait on", { trip: PARTY_TRIP }),
  sample("guest.welcome", "no name, and no offer", {
    ...SAMPLES["guest.welcome"],
    firstName: "there",
    offer: null,
  }),
  sample(
    "owner.confirm_request",
    "a manager's copy, asked again on a change after the guest paid",
    {
      charter: sampleCharter({
        ownerName: null,
        payCents: null,
        occasion: null,
        place: null,
        booked: true,
      }),
      answerBy: "Fri 2:15 PM EST",
      changed: "was Sat 10 AM-2 PM, now Sat 1-5 PM",
    }
  ),
  sample("owner.new_booking", "a manager's copy", {
    charter: sampleCharter({ payCents: null, booked: true }),
    answerBy: null,
  }),
  sample("owner.new_booking", "paid while the ask is running", {
    charter: sampleCharter({ booked: true }),
    answerBy: "Fri 2:15 PM EST",
  }),
  sample("owner.trip_cancelled", "a boat dropped before it was booked", {
    charter: sampleCharter(),
    dropped: true,
    booked: false,
  }),
  sample("owner.answer_recorded", "a no from a text", {
    charter: sampleCharter(),
    answer: "NO",
    via: "TEXT",
    recordedBy: null,
    reason: "Booked elsewhere",
  }),
  sample("captain.trip_cancelled", "taken off the boat", {
    sheet: sampleSheet(),
    why: "TAKEN_OFF",
  }),
  sample("guest.trip_link", "a party, no hold, full payment only", {
    trip: {
      ...PARTY_TRIP,
      money: sampleMoney({
        ...UNPAID,
        totalCents: 613_600,
        feeCents: 23_600,
        balanceCents: 613_600,
        options: [{ option: "FULL", amountCents: 613_600 }],
      }),
    },
    holdExpiresAt: null,
    tripUrl: "https://kos.test/profile/trips/trip-1",
  }),
  sample("guest.trip_link", "an old card fee label", {
    trip: sampleTrip({
      money: UNPAID,
      lines: [
        { label: "Charter, 4 hours", amountCents: 200_000 },
        { label: "Credit card processing fee", amountCents: 8_000 },
      ],
    }),
    holdExpiresAt: null,
    tripUrl: "https://kos.test/profile/trips/trip-1",
  }),
  sample("guest.payment_receipt", "paid in full", {
    trip: sampleTrip({ money: PAID_IN_FULL }),
    receipt: {
      paidTodayCents: 104_000,
      paidTotalCents: 208_000,
      leftCents: 0,
      dueDate: null,
      status: "PAID",
      lines: [
        { label: "Charter, 4 hours", amountCents: 200_000 },
        { label: "Service fee", amountCents: 8_000 },
      ],
    },
  }),
  sample("guest.payment_receipt", "below the deposit", {
    // A $500 Zelle against the $1,040 deposit: the trip is still Quoted, the date not reserved.
    trip: sampleTrip({
      money: sampleMoney({
        receivedCents: 50_000,
        paidCents: 50_000,
        balanceCents: 158_000,
        status: "PARTLY_PAID",
        options: [
          { option: "DEPOSIT", amountCents: 54_000 },
          { option: "FULL", amountCents: 158_000 },
        ],
      }),
    }),
    receipt: {
      paidTodayCents: 50_000,
      paidTotalCents: 50_000,
      leftCents: 158_000,
      dueDate: "2026-10-30",
      status: "PARTLY_PAID",
      lines: [
        { label: "Charter, 4 hours", amountCents: 200_000 },
        { label: "Service fee", amountCents: 8_000 },
      ],
    },
  }),
  sample("guest.payment_receipt", "the deposit that confirmed the trip", {
    // The owner's OK and the captain came first: guest.trip_confirmed went just before this.
    trip: sampleTrip(),
    receipt: {
      paidTodayCents: 104_000,
      paidTotalCents: 104_000,
      leftCents: 104_000,
      dueDate: "2026-10-30",
      status: "DEPOSIT_PAID",
      lines: [
        { label: "Charter, 4 hours", amountCents: 200_000 },
        { label: "Service fee", amountCents: 8_000 },
      ],
    },
    confirmed: true,
  }),
  sample("guest.payment_receipt", "a migrated price adjustment", {
    trip: sampleTrip({ money: PAID_IN_FULL }),
    receipt: {
      paidTodayCents: 208_000,
      paidTotalCents: 208_000,
      leftCents: 0,
      dueDate: null,
      status: "PAID",
      lines: [
        { label: "Charter, 4 hours", amountCents: 200_000 },
        { label: "Price adjustment (before the rebuild): Azimut 60", amountCents: 8_000 },
      ],
    },
  }),
  sample("guest.trip_confirmed", "paid in full", { trip: sampleTrip({ money: PAID_IN_FULL }) }),
  sample("guest.balance_changed", "paid in full before the change", {
    trip: sampleTrip({
      money: sampleMoney({
        receivedCents: 190_000,
        paidCents: 190_000,
        balanceCents: 18_000,
        options: [{ option: "BALANCE", amountCents: 18_000 }],
      }),
    }),
    totalBeforeCents: 190_000,
  }),
  sample("guest.trip_details", "the second boat of a party", {
    trip: PARTY_TRIP,
    tripBoatId: "tb-2",
  }),
  sample("guest.trip_details", "no meeting point yet", {
    trip: sampleTrip({
      boats: [{ ...AZIMUT, dockInfo: null, parkingInfo: null, pickupLocation: null }],
    }),
    tripBoatId: "tb-1",
  }),
  sample("guest.thank_you", "no review link", { trip: sampleTrip(), reviewUrl: null }),
  sample("guest.trip_cancelled", "by KOS Yachts", { trip: PARTY_TRIP, reason: "KOS" }),
  sample("guest.refund_issued", "by Zelle", {
    trip: sampleTrip(),
    amountCents: 25_000,
    method: "ZELLE",
  }),
  sample("guest.refund_issued", "no method", {
    trip: sampleTrip(),
    amountCents: 25_000,
    method: null,
  }),
  sample("guest.refund_issued", "a cancelled trip, a second refund", {
    // Paid $1,040, refunded $250 earlier and $500 today: a cancelled trip owes nothing.
    trip: sampleTrip({
      money: sampleMoney({
        totalCents: 158_000,
        refundedCents: 75_000,
        paidCents: 29_000,
        balanceCents: 0,
        status: "PARTLY_REFUNDED",
        options: [],
      }),
    }),
    amountCents: 50_000,
    method: "CARD",
  }),
  sample("guest.refund_issued", "a bank refund still pending", {
    trip: sampleTrip({ money: sampleMoney({ refundedCents: 0 }) }),
    amountCents: 50_000,
    method: "BANK_DEBIT",
  }),
  sample("guest.account_invite", "no trip yet", {
    name: "Maria",
    email: "maria@example.com",
    signInUrl: "https://kos.test/sign-in",
    tripRef: null,
  }),
  sample("guest.reply", "a lead, one line", {
    text: "Three boats are free that Saturday. Call me when you have a minute?",
    tripRef: null,
  }),
  sample("auth.sign_in_code", "confirming the signed-in account's email", {
    code: "482913",
    expiresInMinutes: 10,
    purpose: "confirm-email",
  }),
  sample("auth.sign_in_code", "approving an email change, to the current address", {
    code: "482913",
    expiresInMinutes: 10,
    purpose: "approve-email-change",
    newEmail: "maria.new@example.com",
  }),
  sample("auth.sign_in_code", "an email change's code, to the new address", {
    code: "482913",
    expiresInMinutes: 10,
    purpose: "change-email",
  }),
  sample("auth.reset_password", "setting up a new admin", {
    kind: "setup",
    name: "Dana",
    url: "https://kos.test/reset?token=abc",
    email: "dana@example.com",
    signInUrl: "https://kos.test/sign-in",
    roles: ["admin", "superadmin"],
  }),
  sample("auth.reset_password", "setting up someone in operations", {
    kind: "setup",
    name: "Robin",
    url: "https://kos.test/reset?token=abc",
    email: "robin@example.com",
    signInUrl: "https://kos.test/sign-in",
    roles: ["ops"],
  }),
  sample("auth.reset_password", "setting up a captain who is crew too, no name", {
    kind: "setup",
    name: null,
    url: "https://kos.test/reset?token=abc",
    email: "sam@example.com",
    signInUrl: "https://kos.test/sign-in",
    roles: ["captain", "crew"],
  }),
  sample("auth.reset_password", "setting up a login with no role yet", {
    kind: "setup",
    name: "Lee",
    url: "https://kos.test/reset?token=abc",
    email: "lee@example.com",
    signInUrl: "https://kos.test/sign-in",
    roles: ["customer"],
  }),
  sample("auth.reset_password", "a first password, for someone who signs in by code", {
    kind: "choose-password",
    name: "Maria",
    url: "https://kos.test/reset?token=abc",
  }),
  sample("owner.paid", "by Zelle, two charters, no Earnings link", {
    ownerName: "Sam Rivera",
    method: "ZELLE",
    totalCents: 280_000,
    payouts: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-11-07", amountCents: 160_000 },
      { tripRef: "KOS-1051", boatName: "Azimut 60", tripDate: "2026-11-14", amountCents: 120_000 },
    ],
  }),
  sample("owner.paid", "outside the app", {
    ownerName: "Sam Rivera",
    method: "OUTSIDE_APP",
    totalCents: 160_000,
    payouts: [
      { tripRef: "KOS-1042", boatName: "Azimut 60", tripDate: "2026-11-07", amountCents: 160_000 },
    ],
    earningsUrl: null,
  }),
  sample("owner.invite", "an owner, invited by KOS Yachts", {
    accountName: "Rivera Yachts",
    invitedBy: null,
    role: "OWNER",
    acceptUrl: "https://kos.test/owner-invite/tok",
    expiresAt: "2026-10-29T15:00:00.000Z",
  }),
  sample("owner.insurance_expiring", "the team copy", {
    boatName: "Azimut 60",
    expiry: "2026-11-15",
    audience: "team",
    boatUrl: "https://kos.test/admin/boats/boat-1",
  }),
  sample("owner.insurance_expiring", "no boat link", {
    boatName: "Azimut 60",
    expiry: "2026-11-15",
    audience: "owner",
    boatUrl: null,
  }),
  sample("owner.monthly_statement", "no charters, a voided payout", {
    ownerName: "Sam Rivera",
    month: "2026-09",
    trips: [],
    ownerPayCents: 0,
    paidCents: -50_000,
    owedCents: 0,
    payouts: [
      { tripRef: "KOS-1001", boatName: "Azimut 60", tripDate: "2026-08-30", amountCents: -50_000 },
    ],
  }),
  sample("captain.trip_assigned", "not booked yet, no dock, pickup, occasion or notes", {
    sheet: sampleSheet({
      booked: false,
      dock: null,
      pickup: null,
      occasion: null,
      guestNotes: null,
    }),
    issuedAt: "2026-10-22T15:04:00.000Z",
  }),
  sample("captain.trip_tomorrow", "the dock only", {
    sheet: sampleSheet({ pickup: null, guestNotes: null }),
  }),
  sample("team.alert", "the not-confirmed job", {
    kind: "not_confirmed",
    subject: "KOS-1042 isn't confirmed yet",
    heading: "Trip not confirmed",
    lines: [
      { label: "Trip", value: "KOS-1042" },
      { label: "Guest", value: "Maria Lopez" },
      { label: "Azimut 60", value: "Sat, Nov 7 · 10:00 AM – 2:00 PM EST" },
      { label: "Azimut 60", value: "Needs the owner's OK and a captain" },
    ],
    note: "Every boat needs the owner's OK and a captain before the trip is confirmed.",
    link: "https://kos.test/admin/trips/trip-1",
    tripId: "trip-1",
    dedupeKey: "team:not_confirmed:trip-1:2026-11-07T15:00:00.000Z",
  }),
  sample(
    "team.alert",
    "an access change, to every super admin",
    accessAlert(ACCESS_CHANGE, "https://kos.test/admin/settings/members")
  ),
  sample(
    "team.alert",
    "a sign-in email change, to the old address",
    oldAddressAlert({
      ...ACCESS_CHANGE,
      kind: "email",
      after: ACCESS_CHANGE.before,
      newEmail: "dana.r@example.com",
      oldEmailConfirmed: true,
    })
  ),
  sample("team.alert", "the reply-due job, no note", {
    kind: "reply_due",
    subject: "Reply due: Maria Lopez",
    heading: "A lead is waiting for a reply (promised within 24 hours)",
    lines: [
      { label: "Guest", value: "Maria Lopez" },
      { label: "Came in", value: "21 hours ago" },
      { label: "Assigned", value: "Unassigned" },
    ],
    link: "https://kos.test/admin/trips/leads/inq-1",
    inquiryId: "inq-1",
  }),
];

/** Every payload: one per template, then the variants. */
export const ALL_SAMPLES: TemplateSample[] = [
  ...(Object.keys(SAMPLES) as TemplateName[]).map((name) =>
    sample(name, "sample", SAMPLES[name] as TemplateData[typeof name])
  ),
  ...VARIANTS,
];
