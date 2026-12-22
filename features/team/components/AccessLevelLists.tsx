import { useId } from "react";
import type { TeamAccess } from "@/features/users/user-roles.constants";
import { NOTHING_OFF_LIMITS, TEAM_ACCESS_LISTS, type AccessLine } from "../domain/access-levels";

/**
 * One side: its tiny heading, tied to the list under it, or a muted line
 * when it's empty. The gap between lines is wider than a wrapped line's, so
 * a line that wraps still reads as one. The hidden ": ", "; " and "." are
 * for screen readers, which read a radio card's lists as one description
 * (aria-describedby) and would otherwise run them together. Lines are split
 * by "; ", not ", ", because many lines have a comma of their own ("Trips,
 * leads and calendar").
 */
function Side({
  heading,
  lines,
  empty,
}: {
  heading: string;
  lines: readonly AccessLine[];
  empty?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <p id={id} className="text-xs font-medium text-muted-foreground">
        {heading}
        <span className="sr-only">: </span>
      </p>
      {lines.length > 0 ? (
        <ul aria-labelledby={id} className="mt-1.5 flex flex-col gap-2 text-xs leading-snug">
          {lines.map((line, i) => (
            <li key={line.words} className="text-foreground/85">
              {line.words}
              <span className="sr-only">{i < lines.length - 1 ? "; " : ". "}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-xs leading-snug text-muted-foreground">
          {empty}
          <span className="sr-only">. </span>
        </p>
      )}
    </div>
  );
}

/**
 * What a level can and can't do, under its badge (Settings > Workspace
 * members' Access levels and its level cards): "Can" on the left, "Can't"
 * on the right, a few plain words a line (TEAM_ACCESS_LISTS, proved against
 * the permissions by access-levels.test.ts). The two sides stack only when
 * the box is too narrow for both. `id` lets a radio card point at it
 * (aria-describedby).
 */
export function AccessLevelLists({ access, id }: { access: TeamAccess; id?: string }) {
  const { can, cant } = TEAM_ACCESS_LISTS[access];
  return (
    <div id={id} className="@container w-full">
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 @[14rem]:grid-cols-2">
        <Side heading="Can" lines={can} />
        <Side heading="Can't" lines={cant} empty={NOTHING_OFF_LIMITS} />
      </div>
    </div>
  );
}
