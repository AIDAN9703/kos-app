/**
 * Staff typed a guest's email, and it's someone's who is only on the mailing
 * list (isListOnly). Often that's the same person, and their two records
 * become one; after a slip of the keyboard it isn't, and joining them would
 * take the other person, and their unsubscribe, off KOS's list. So staff are
 * asked first (updateCustomerDetails). Pure.
 */

import { UserFacingError } from "@/shared/lib/errors";

/** The person on the mailing list who has the address. */
export interface ListedPerson {
  /** Their customer id: a yes is for this record and no other. */
  id: string;
  name: string;
  email: string;
  unsubscribed: boolean;
}

/** Nothing was saved: staff say first whether the guest and this person are the same. */
export class SamePersonQuestion extends UserFacingError {
  constructor(readonly listed: ListedPerson) {
    super(`Not saved. ${listed.name} is on the mailing list with that email.`, 409);
    this.name = "SamePersonQuestion";
  }
}
