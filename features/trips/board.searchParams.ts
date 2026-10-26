import type { AttentionFlag } from "./domain/attention";
import { ATTENTION_FLAG_LABELS } from "./trip-presentation";

/**
 * Which attention flags a viewer may see on rows and filter by. The Trips
 * list's URL state is features/pipeline/pipeline.searchParams.ts; the
 * Calendar's is components/calendar/calendar-search-params.ts.
 */

const ATTENTION_FLAGS = Object.keys(ATTENTION_FLAG_LABELS) as AttentionFlag[];

/** Owner-pay flags: only for viewers who see the company's economics (trip:view-economics, section 9). */
const ECONOMICS_FLAGS: readonly AttentionFlag[] = ["OWNER_PAY_MISSING", "OWNER_PAY_DECISION"];

/** The attention flags a viewer may see on rows and filter by. */
export function attentionFlagsFor(canSeeEconomics: boolean): AttentionFlag[] {
  return canSeeEconomics ? ATTENTION_FLAGS : ATTENTION_FLAGS.filter((f) => !ECONOMICS_FLAGS.includes(f));
}
