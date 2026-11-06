import { createHash } from "node:crypto";
import type { DBAdapter } from "better-auth";

/**
 * How many sign-in codes go out per email address or phone number, counted in
 * Better Auth's rate_limit table through its adapter, so every server shares
 * one count (memory would be per instance). Better Auth's own limiter counts
 * per caller and path (its key is `ip|path`), so on its own it would make
 * people behind one address (an office, a phone carrier) run out together;
 * these counts follow the address instead, and the per-caller limits are a
 * looser backstop.
 *
 * Keys start "code-send:", which Better Auth's never do, and end in a hash,
 * so no address is stored. Each count is a fixed window from its first send.
 * Better Auth deletes rate_limit rows older than its longest window (an hour,
 * /sign-up/email), so a window here is an hour at most.
 */

/** At most `max` sends in `window` seconds (an hour at most). */
export type SendLimit = { window: number; max: number };

/** 3 codes per email address, or per phone number, every 10 minutes. */
export const CODES_PER_ADDRESS: SendLimit = { window: 10 * 60, max: 3 };

/** Texted codes per caller: 10 every 10 minutes (SMS costs money). */
export const TEXT_CODES_PER_CALLER: SendLimit = { window: 10 * 60, max: 10 };

/** What a count follows: an email address, a phone number, or the caller asking for texts. */
type Counted = "email" | "phone" | "phone-caller";

/** A count's key: what it follows, then a hash of the value, trimmed and lowercased. */
export function codeSendKey(counted: Counted, value: string): string {
  const hash = createHash("sha256").update(value.trim().toLowerCase()).digest("base64url");
  return `code-send:${counted}:${hash}`;
}

export type SendDecision = { allowed: true } | { allowed: false; retryAfter: number };

/** The calls a count makes on Better Auth's adapter (any instance's: its options don't matter here). */
type CountStore = Pick<DBAdapter, "findMany" | "create" | "incrementOne">;

const MODEL = "rateLimit";

type Row = { key: string; count: number; lastRequest: number | bigint };

/** The count's row. Its lastRequest is when its window started: counting doesn't move it. */
async function readRow(adapter: CountStore, key: string): Promise<Row | undefined> {
  const [row] = await adapter.findMany<Row>({
    model: MODEL,
    where: [{ field: "key", value: key }],
  });
  return row ? { ...row, lastRequest: Number(row.lastRequest) } : undefined;
}

/**
 * Counts one send under `key`, or refuses it once this window holds
 * `limit.max` (a refusal counts nothing; retryAfter is the seconds left).
 * Each write is guarded by what it read, so two servers counting at once
 * can't both take the last place: the loser reads again.
 */
export async function takeSend(
  adapter: CountStore,
  key: string,
  limit: SendLimit
): Promise<SendDecision> {
  const windowMs = limit.window * 1000;
  // Each extra round means another server wrote the row in between.
  for (let round = 0; round < 5; round += 1) {
    const now = Date.now();
    const row = await readRow(adapter, key);
    if (!row) {
      const made = await adapter
        .create({ model: MODEL, data: { key, count: 1, lastRequest: now } })
        .then(
          () => true,
          async (error: unknown) => {
            // The key is unique: another server made the row first.
            if (await readRow(adapter, key)) return false;
            throw error;
          }
        );
      if (made) return { allowed: true };
      continue;
    }
    const started = Number(row.lastRequest);
    const sameWindow = [
      { field: "key", value: key },
      { field: "lastRequest", value: started },
    ];
    if (now - started >= windowMs) {
      // A new window, unless another server started it first.
      const restarted = await adapter.incrementOne({
        model: MODEL,
        where: sameWindow,
        increment: {},
        set: { count: 1, lastRequest: now },
      });
      if (restarted) return { allowed: true };
      continue;
    }
    const counted = await adapter.incrementOne({
      model: MODEL,
      where: [...sameWindow, { field: "count", operator: "lt", value: limit.max }],
      increment: { count: 1 },
    });
    if (counted) return { allowed: true };
    const fresh = await readRow(adapter, key);
    if (fresh && fresh.lastRequest === started) {
      return {
        allowed: false,
        retryAfter: Math.max(1, Math.ceil((started + windowMs - now) / 1000)),
      };
    }
  }
  // Still changing under us after every round: send nothing rather than guess.
  return { allowed: false, retryAfter: 1 };
}
