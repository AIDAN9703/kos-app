import { phoneDigits } from "@/shared/domain/contact";

/**
 * Numbers offers can go to by text (rule 14.9). Who gets them is asked in SQL only: whyNotTextedSql
 * (queries/textable-sql.ts), on the patterns here. Pure.
 */

/** Why someone gets no offers by text, first reason first. */
export type WhyNotTexted =
  /** Off for everyone until they tick its own box: US law asks for that yes. */
  | "NO_CONSENT"
  /** They said yes for another number. */
  | "NUMBER_CHANGED"
  | "NOT_A_US_NUMBER"
  /** That number texted STOP: on their record, another guest's or an owner's. */
  | "OPTED_OUT"
  | "BROKERS_CLIENT"
  | "DEACTIVATED";

/** A US number as it's stored: +1, an area code, seven digits. */
export const US_NUMBER_PATTERN = /^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/;

/**
 * +1 area codes offers don't go to: Canada and the Caribbean, which have their own laws, and
 * Hawaii and the Pacific islands, where noon in Miami is too early.
 */
export const LEFT_OUT_AREA_CODES: readonly string[] = [
  ..."204 226 236 249 250 257 263 289 306 343 354 365 367 368 382 403 416 418 428 431 437 438 450 468 474 506 514 519 548 579 581 584 587 600 604 613 622 633 639 644 647 655 672 677 683 688 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905 942".split(
    " "
  ),
  ..."242 246 264 268 284 345 441 473 649 658 664 721 758 767 784 809 829 849 868 869 876".split(
    " "
  ),
  ..."808 670 671 684".split(" "),
];

/** The last ten digits of a US number, with or without its leading 1. */
function tenDigits(phone: string | null): string | null {
  const digits = phoneDigits(phone);
  if (digits === null) return null;
  return digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
}

/** Whether a yes given for one number still counts for the number on record now. */
export function isSameNumber(a: string | null, b: string | null): boolean {
  const one = tenDigits(a);
  return one !== null && one === tenDigits(b);
}
