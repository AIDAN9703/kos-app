/**
 * The owner's boat in profile, bow to the right, one drawing per boat type.
 * Every drawing shares a 240 × 100 box with the waterline at y = 84, so the
 * scene can float any of them at the same height.
 */

const HULL = "#fbfaf6";
const SHADE = "#dde3e9";
const GLASS = "#1d3549";
const NAVY = "#27445c";
const GOLD = "#c9b987";
const RAIL = "#c6cfd7";
const SPAR = "#8d99a5";

export type BoatKind = "yacht" | "sport" | "pontoon" | "fishing" | "sail";

/** Where the waterline sits in the drawing, as a share of its height. */
export const WATERLINE = 0.84;

const KIND_BY_CATEGORY: Record<string, BoatKind> = {
  YACHT: "yacht",
  SPEEDBOAT: "sport",
  PONTOON: "pontoon",
  FISHING: "fishing",
  SAILBOAT: "sail",
};

/** The drawing for a listing's boat type ("Something else" gets the sport boat). */
export const boatKindFor = (category: string): BoatKind => KIND_BY_CATEGORY[category] ?? "sport";

function Yacht() {
  return (
    <>
      <path d="M6 58C70 61 160 61 236 49 229 68 216 84 203 91H24q-9 0-11-8Z" fill={HULL} />
      <path
        d="M9.5 72C80 76 170 74 222 68c-6 11-12 19-19 23H24q-9 0-11-8Z"
        fill={SHADE}
        opacity=".55"
      />
      <rect x="1" y="79" width="13" height="2.6" rx="1.3" fill={SHADE} />
      <path d="M34 58.5 40 43q1.5-3 5-3h101q10 0 17 6l18 12.5Z" fill={HULL} />
      <path d="M47 45h95q9 0 15 5l7 5H45Z" fill={GLASS} />
      <path d="M70 45v10M95 45v10M120 45v10" stroke={HULL} strokeWidth="1.6" />
      <path d="M8 62.5C72 65.5 160 65.5 232 54" stroke={GOLD} strokeWidth="1.4" fill="none" />
      <path d="M150 66h10v3.4h-10zM166 65.3h10v3.4h-10zM182 64.2h10v3.4h-10z" fill={GLASS} />
      <path d="M26 37h124q6 0 8 3H26Z" fill={SHADE} />
      <path d="M30 40l2 18" stroke={SHADE} strokeWidth="2" />
      <path d="M62 37l4-8h56q6 0 10 4l5 4Z" fill={HULL} />
      <path d="M122 29q6 0 10 4l5 4h-8Z" fill={GLASS} />
      <path d="M58 19h68q5 0 5 2.5H56q0-2.5 2-2.5Z" fill={NAVY} />
      <path d="M66 21.5l4 7.5M118 21.5l4 7.5" stroke={SHADE} strokeWidth="1.8" />
      <path d="M92 19v-8" stroke={SHADE} strokeWidth="1.6" />
      <ellipse cx="92" cy="10" rx="6" ry="2.2" fill={HULL} />
      <path d="M100 19V6" stroke={SHADE} />
      <path
        d="M178 54.5 228 47M190 53v3.5M204 50.8v3.6M218 48.6v3.6"
        stroke={RAIL}
        strokeWidth="1.1"
        fill="none"
      />
      <path d="M9 58V46" stroke={SHADE} />
      <path d="M9 46 1 48.5 9 51Z" fill={GOLD} />
    </>
  );
}

function Sport() {
  return (
    <>
      <path d="M10 62C72 65 160 64 236 52 228 70 215 85 202 91H26q-9 0-11-7Z" fill={HULL} />
      <path
        d="M11.5 68C74 71 162 70 231 59.5 229 64 227 67 224.5 70.5 162 79 76 80 13 77.5Z"
        fill={NAVY}
      />
      <rect x="4" y="80" width="13" height="2.6" rx="1.3" fill={SHADE} />
      <path d="M22 62h40v-3.5q0-1.5-2-1.5H26q-4 0-4 3Z" fill={SHADE} />
      <path d="M64 62.5C80 50 104 45 136 46.5q8 .5 14 4.5l20 10Z" fill={HULL} />
      <path
        d="M106 47c12-1.5 24-1 32 .5q6 1.5 10 4.5l12 7.5-14-.5C136 53 122 50 106 50.5Z"
        fill={GLASS}
      />
      <path d="M70 62.5 80 39h18l-4 5.5h-7L80 62.5Z" fill={HULL} />
      <path d="M88 39v-6" stroke={SHADE} strokeWidth="1.2" />
      <circle cx="88" cy="32" r="1.6" fill={SHADE} />
      <path d="M172 58.5 226 50.5" stroke={RAIL} strokeWidth="1.1" />
    </>
  );
}

function Pontoon() {
  return (
    <>
      <path d="M16 79h190q20 0 28 6-8 6-28 6H16q-6 0-6-6t6-6Z" fill="#cdd5dc" />
      <path d="M16 79h190q20 0 28 6H10q0-6 6-6Z" fill="#e8edf1" />
      <rect x="14" y="73" width="206" height="6" rx="1.5" fill={NAVY} />
      <path d="M20 73V55q0-2 2-2h74v20Z" fill={HULL} />
      <path d="M112 73V55h84q8 0 12 7l4 11Z" fill={HULL} />
      <path d="M20 60h76M112 60h94" stroke={GOLD} strokeWidth="1.6" />
      <path d="M122 55l4-9h12l2 9Z" fill={SHADE} />
      <path d="M126 46l3-6h4l5 6Z" fill={GLASS} />
      <path d="M52 30q48-8 98 0v4q-50-7-98 0Z" fill={NAVY} />
      <path d="M56 33 48 53M146 33l8 22M100 28v25" stroke={SHADE} strokeWidth="1.4" />
      <path d="M4 62h9q2 0 2 2v12H9v10H5V76H3V64q0-2 1-2Z" fill={GLASS} />
    </>
  );
}

function Fishing() {
  return (
    <>
      <path d="M12 60C72 63 160 62 237 46 229 67 215 85 202 91H26q-9 0-11-7Z" fill={HULL} />
      <path
        d="M13.5 70C76 73 164 72 228 60c-3 6-6 10-9 14C164 82 78 82 14.8 79Z"
        fill={SHADE}
        opacity=".6"
      />
      <path d="M12.5 64.5C74 67.5 162 66.5 233 52" stroke={NAVY} strokeWidth="2" fill="none" />
      <path d="M2 50h10q2 0 2 2v14H9v18H5V66H1V52q0-2 1-2Z" fill={GLASS} />
      <rect x="84" y="50" width="12" height="10.5" rx="1.5" fill={SHADE} />
      <path d="M100 60.5V48q0-2 2-2h18l6 14.5Z" fill={HULL} />
      <path d="M112 46l2-8h4l6 14-4-6Z" fill={GLASS} />
      <path d="M76 28h58q4 0 4 2.5H74q0-2.5 2-2.5Z" fill={NAVY} />
      <path d="M88 30.5 92 50M122 30.5 118 46" stroke={SHADE} strokeWidth="1.8" />
      <path d="M80 28 72 8M86 28 80 6M92 28 88 5" stroke={GLASS} strokeWidth=".9" />
      <path d="M110 28 60 2" stroke={SPAR} />
      <path d="M176 57 230 47" stroke={RAIL} strokeWidth="1.1" />
    </>
  );
}

function Sail() {
  return (
    <>
      <path d="M120 4 226 60M120 4 26 66" stroke={SPAR} strokeWidth=".7" />
      <path d="M22 66C80 69 165 68 232 60 226 72 212 86 200 91H46q-16-2-22-15Z" fill={HULL} />
      <path d="M23 70.5C82 73.5 166 72.5 229 64.5" stroke={NAVY} strokeWidth="1.8" fill="none" />
      <path d="M84 66.5l6-8.5h60q6 0 10 4l6 4.5Z" fill={HULL} />
      <path d="M96 60.5h10v3H96zM112 60.5h10v3h-10zM128 60.5h10v3h-10z" fill={GLASS} />
      <path d="M120 66V3" stroke={SPAR} strokeWidth="2.2" />
      <path d="M120 54 58 56" stroke={SPAR} strokeWidth="1.8" />
      <path d="M117.5 6C104 24 80 44 60 53.5L117.5 52Z" fill={HULL} />
      <path d="M123 8c27 20 63 42 93 52l-93 1.5Z" fill="#f1ede3" />
      <path d="M120 3l10 2.5L120 8Z" fill={GOLD} />
    </>
  );
}

const DRAWINGS: Record<BoatKind, () => React.ReactNode> = {
  yacht: Yacht,
  sport: Sport,
  pontoon: Pontoon,
  fishing: Fishing,
  sail: Sail,
};

/** A boat type's drawing on a patch of sea: the picture in the boat-type picker. */
export function BoatTile({ category }: { category: string }) {
  return (
    <span
      aria-hidden
      className="relative block h-9 w-14 shrink-0 overflow-hidden rounded-md bg-linear-to-b from-[#8cc4e2] to-[#dff1f6]"
    >
      {/* 46px wide, so its waterline (84% down) meets the 11px of water below. */}
      <span className="absolute top-[9px] left-[5px] w-[46px]">
        <BoatSilhouette kind={boatKindFor(category)} />
      </span>
      <span className="absolute inset-x-0 bottom-0 h-[11px] bg-[#2f6f8a]" />
    </span>
  );
}

export function BoatSilhouette({ kind }: { kind: BoatKind }) {
  const Drawing = DRAWINGS[kind];
  return (
    <svg viewBox="0 0 240 100" className="block h-auto w-full overflow-visible" aria-hidden>
      <Drawing />
    </svg>
  );
}
