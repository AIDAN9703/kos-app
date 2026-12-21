/**
 * A boat's money by permission (staff roles spec, money behind money
 * permissions 4). The owner's nets and the markup are KOS's economics: a
 * viewer without trip:view-economics gets them blank. Changing what sets the
 * margin (the rates and nets, the markup, the cleaning fee, add-on costs)
 * needs boat:edit-rates. The guest's side (guest prices, the cleaning fee
 * guests pay) is shown to anyone who sees the boat. Pure.
 */

/** The booking settings that set what KOS keeps: changing either needs boat:edit-rates. */
export const RATE_SETTINGS = ["markupPercent", "cleaningFeeCents"] as const;

/** Whether a booking-settings patch changes the markup or the cleaning fee. */
export function touchesRateSettings(patch: object): boolean {
  const fields = patch as Partial<Record<(typeof RATE_SETTINGS)[number], unknown>>;
  return RATE_SETTINGS.some((key) => fields[key] !== undefined);
}

/**
 * A rate as this viewer sees it: its owner's net blank without economics.
 * `hasOwnerNet` says whether it has one either way, so "Can't be quoted"
 * and To go live stay right without the amount.
 */
export function rateFor<R extends { ownerNetCents: number | null }>(
  rate: R,
  economics: boolean
): R & { hasOwnerNet: boolean } {
  return {
    ...rate,
    ownerNetCents: economics ? rate.ownerNetCents : null,
    hasOwnerNet: rate.ownerNetCents !== null,
  };
}
