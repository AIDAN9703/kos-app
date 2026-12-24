import type { CampaignStarter } from "@/features/marketing/domain/starters";
import { cn } from "@/shared/lib/utils/general-utils";

/** What stands where in an email: its image, its headline, its lines, its code and its button. */
type Block = "image" | "headline" | "lines" | "code" | "button";

/** The New campaign tiles: a starter each, and the two that open a page of their own. */
type Tile = CampaignStarter | "WELCOME" | "IDEAS";

const BLOCKS: Record<Tile, Block[]> = {
  HOLIDAY: ["headline", "lines", "code", "button"],
  NEW_BOAT: ["image", "headline", "button"],
  BLANK: [],
  WELCOME: ["headline", "lines", "button"],
  IDEAS: ["headline", "lines", "headline", "lines"],
};

const LOOK: Record<Block, string> = {
  image: "h-5 w-full rounded-xs bg-background/30",
  headline: "h-1 w-7 rounded-full bg-background/70",
  lines: "h-1 w-full rounded-full bg-background/25",
  code: "h-2 w-7 rounded-xs border border-dashed border-background/50",
  button: "h-1.5 w-5 rounded-full bg-highlight",
};

/** A template's layout, drawn as a small page: what tells the cards apart before the words do. */
export function TemplateSketch({ of }: { of: Tile }) {
  const blocks = BLOCKS[of];
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-16 w-13 shrink-0 flex-col items-center justify-center gap-1.5 rounded-md p-1.5",
        blocks.length > 0 ? "bg-foreground/85" : "border border-dashed border-muted-foreground/60"
      )}
    >
      {blocks.map((block, i) => (
        <span key={i} className={LOOK[block]} />
      ))}
    </span>
  );
}
