"use client";

import { Search } from "lucide-react";
import { useCommandBar } from "@/shared/admin/components/command-bar/CommandBarProvider";
import { cn } from "@/shared/lib/utils/general-utils";
import { circleClass } from "./controls";

/** Opens search (⌘K): a round pill with the shortcut from md, a circle below. */
export function SearchButton() {
  const { openSearch } = useCommandBar();
  return (
    <button
      type="button"
      onClick={openSearch}
      aria-label="Search (⌘K)"
      title="Search (⌘K)"
      className={cn(circleClass, "md:w-auto md:gap-2 md:pr-2 md:pl-3")}
    >
      <Search />
      <kbd
        aria-hidden
        className="hidden rounded-full bg-glass-inset px-2 py-0.5 font-sans text-xs font-semibold md:block"
      >
        ⌘K
      </kbd>
    </button>
  );
}
