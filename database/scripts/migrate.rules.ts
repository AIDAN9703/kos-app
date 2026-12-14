/**
 * The pure parts of migrate.ts: which pending files a run applies, and when the legacy
 * drop needs saying. No database and no file read here.
 */

import { Refusal } from "./target.rules";

/** 0088's group. On prod it runs only after the branch kept at 0087 (SCHEMA §13). */
export const DROP_GROUP = "drop-legacy";

export type Step = { tag: string; txGroup: string | null };

/**
 * The pending files up to and including `through`. A tag that names no file is refused, and
 * so is one inside a tx-group, which would land part of the group. A tag already applied
 * leaves nothing to apply.
 */
export function pendingThrough<T extends Step>(files: T[], pending: T[], through: string): T[] {
  if (!files.some((file) => file.tag === through))
    throw new Refusal(`--through: no migration is named ${through}.`);
  const end = pending.findIndex((file) => file.tag === through);
  if (end === -1) return [];
  const [last, next] = [pending[end], pending[end + 1]];
  if (last.txGroup && next?.txGroup === last.txGroup) {
    throw new Refusal(
      `--through ${through} stops inside tx-group ${last.txGroup}, which lands whole.`
    );
  }
  return pending.slice(0, end + 1);
}

/**
 * Refuses a run that would apply the drop-legacy group without `--include-drop`:
 * - with `--through`, on any database: the flag holds files back, and a later tag would
 *   otherwise run the drop on the way;
 * - on prod, with or without `--through`: one forgotten flag must not drop the legacy
 *   tables and the rebuild's log before the report, the checks, after-rebuild and the
 *   branch kept at 0087 (SCHEMA §13).
 * A rehearsal on any other host may still run to the end with no flag.
 */
export function assertDropMeant(
  selected: Step[],
  o: { isProd: boolean; through: string | undefined; includeDrop: boolean }
) {
  if (o.includeDrop) return;
  const drop = selected.find((file) => file.txGroup === DROP_GROUP);
  if (!drop) return;
  if (o.through === undefined && !o.isProd) return;
  const run = o.through === undefined ? "This run" : `--through ${o.through}`;
  throw new Refusal(
    `${run} would apply ${drop.tag}, which drops the legacy tables. ` +
      "The report, the checks, after-rebuild and the branch kept at 0087 come first (SCHEMA §13); " +
      "stop before it with --through 0087_rebuild-data, or pass --include-drop once they are done."
  );
}
