import * as React from "react";
import { Slot } from "@radix-ui/react-slot";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Underlined text tabs on a hairline: route tabs (links, `asChild`) or
 * client filters (buttons). The caller marks the current one with `active`
 * and sets `aria-current="page"` on a link or `aria-pressed` on a filter.
 * Filters go in a named group, and a tab showing a count is named with it
 * ("Unread, 2"), since the count's span would otherwise run into the label.
 *
 *   <TabList role="group" aria-label="Filter conversations">
 *     <Tab active={f === "all"} aria-pressed={f === "all"} aria-label="All, 3" onClick={…}>All …</Tab>
 *     <Tab asChild active={here}><Link href="…" aria-current={here ? "page" : undefined}>Trips</Link></Tab>
 *   </TabList>
 */
function TabList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tab-list"
      className={cn("flex gap-6 border-b border-border", className)}
      {...props}
    />
  );
}

type TabProps = React.ComponentProps<"button"> & {
  /** Render the child (a Link) as the tab. */
  asChild?: boolean;
  /** The current tab: ink with an ink underline. */
  active?: boolean;
};

function Tab({ className, asChild = false, active = false, type, ...props }: TabProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="tab"
      data-active={active || undefined}
      type={asChild ? type : (type ?? "button")}
      className={cn(
        "-mb-px inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 text-meta font-semibold transition-colors",
        active
          ? "border-foreground text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
        className
      )}
      {...props}
    />
  );
}

export { TabList, Tab };
