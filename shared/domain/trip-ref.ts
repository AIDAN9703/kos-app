const PREFIX = "KOS-";
const TRIP_REF = /^KOS[-\s]?(\d+)$/i;
/** trip.number is a Postgres integer. */
const MAX_NUMBER = 2_147_483_647;

/** The reference guests and staff see: 1042 → "KOS-1042". */
export function formatTripRef(n: number): string {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError(`Not a trip number: ${n}`);
  return `${PREFIX}${n}`;
}

/** "KOS-1042", "kos 1042" or "KOS1042" → 1042. Anything else → null. */
export function parseTripRef(text: string): number | null {
  const m = TRIP_REF.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= MAX_NUMBER ? n : null;
}
