import type { OfferField } from "./offer-form-state";

/** Each field's control, for its label and for the form to go to. The discount is one field. */
export const IDS: Record<OfferField, string> = {
  percentBps: "offer-discount",
  amountCents: "offer-discount",
  minCharterCents: "offer-minimum",
  code: "offer-code",
  name: "offer-name",
  openTo: "offer-eligibility",
  pickedCustomerIds: "offer-customers",
  startsOn: "offer-starts",
  bookBy: "offer-ends",
  maxUses: "offer-limit",
  showOnSite: "offer-site",
};

/** Where a field's hint or error sits (Field's own rule), for its control's aria-describedby. */
export const messageId = (id: string): string => `${id}-message`;
