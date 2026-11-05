import type { ReactNode } from "react";
import {
  Circle,
  DollarSign,
  FileText,
  Flag,
  GitBranch,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Sparkles,
  UserCog,
} from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { cn } from "@/shared/lib/utils/general-utils";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { TEAM_TIMEZONE } from "./inquiry-presentation";
import { TimelineStory, type TimelineMarker } from "./TimelineEntry";

/**
 * The activity rail of an inquiry or a customer: events and messages newest
 * first, in day groups with sticky day labels, and the old app's rows folded
 * into "Earlier history" (TimelineStory). Two tiers: milestones (received,
 * became a trip, closed, money) get the big hollow ring; routine lines
 * (replies, notes, people, edits) the small one; the rows are the trip
 * timeline's (TimelineEntry). Times are in the team's zone, the same on the
 * server and in the browser.
 */

const MILESTONE = "milestone";
const MONEY = "money";
const COMMS = "comms";
const PEOPLE = "people";
const CLOSED = "problem";
const QUIET = "quiet";

const STYLES: Record<string, TimelineMarker> = {
  [EVENT_TYPES.INQUIRY_RECEIVED]: { Icon: Sparkles, tone: MILESTONE, major: true },
  [EVENT_TYPES.INQUIRY_CONVERTED]: { Icon: GitBranch, tone: MONEY, major: true },
  [EVENT_TYPES.INQUIRY_CLOSED]: { Icon: Flag, tone: CLOSED, major: true },
  [EVENT_TYPES.INQUIRY_REOPENED]: { Icon: GitBranch, tone: MILESTONE, major: true },
  [EVENT_TYPES.TRIP_CREATED]: { Icon: Sparkles, tone: MILESTONE, major: true },
  [EVENT_TYPES.STAGE_CHANGED]: { Icon: GitBranch, tone: MILESTONE, major: true },
  [EVENT_TYPES.QUOTE_SENT]: { Icon: Mail, tone: MILESTONE, major: true },
  [EVENT_TYPES.INQUIRY_REPLIED]: { Icon: Phone, tone: COMMS },
  [EVENT_TYPES.CONTACT_LOGGED]: { Icon: Phone, tone: COMMS },
  [EVENT_TYPES.NOTE_ADDED]: { Icon: FileText, tone: COMMS },
  [EVENT_TYPES.INQUIRY_CLAIMED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.INQUIRY_ASSIGNED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.CLAIMED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.ASSIGNED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.CUSTOMER_LINKED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.CUSTOMER_BROKER_SET]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.ROLES_CHANGED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.USER_DEACTIVATED]: { Icon: Flag, tone: CLOSED },
  [EVENT_TYPES.USER_REACTIVATED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.LOGIN_DETAILS_CHANGED]: { Icon: Pencil, tone: QUIET },
  [EVENT_TYPES.CUSTOMER_UPDATED]: { Icon: Pencil, tone: QUIET },
  [EVENT_TYPES.CUSTOMER_EMAIL_CLASH]: { Icon: Flag, tone: CLOSED },
  [EVENT_TYPES.CONSENT_CHANGED]: { Icon: Pencil, tone: QUIET },
  // The old app's rows, in Earlier history.
  "legacy.status_changed": { Icon: GitBranch, tone: MILESTONE },
  "lead.created": { Icon: Sparkles, tone: MILESTONE },
};

function markerFor(item: TimelineItem): TimelineMarker {
  // A logged reply's channel, or its contact method when the viewer gets no event data (a broker).
  const channel = (item.data as { channel?: string } | null)?.channel ?? item.contactMethod;
  if (item.kind === "message") {
    return { Icon: channel === "SMS" ? MessageSquare : Mail, tone: COMMS };
  }
  // A reply sent from the app (Reply): the mail or text icon, not the phone.
  if (channel === "EMAIL" || channel === "SMS") {
    if (item.type === EVENT_TYPES.INQUIRY_REPLIED || item.type === EVENT_TYPES.CONTACT_LOGGED) {
      return { Icon: channel === "SMS" ? MessageSquare : Mail, tone: COMMS };
    }
  }
  if (item.type.startsWith("payment.") || item.type.startsWith("refund.")) {
    return { Icon: DollarSign, tone: MONEY, major: item.type === EVENT_TYPES.PAYMENT_RECEIVED };
  }
  return STYLES[item.type] ?? { Icon: Circle, tone: QUIET };
}

const DEFAULT_EMPTY = "Replies, notes and messages will show here.";

/**
 * The part of a panel that scrolls inside it, once the panel is capped at a
 * screen tall (ActivityTimeline, the person page's Activity). It reaches the
 * panel's edges, so its scrollbar sits in the padding.
 */
export function PanelScroll({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-5 -mb-5 min-h-0 flex-1 overflow-y-auto px-5 pb-5 [scrollbar-gutter:stable]">
      {children}
    </div>
  );
}

/**
 * The entries, scrolling inside their panel under sticky day labels: the
 * same story on the lead, the owner and the person page.
 */
export function ActivityStory({
  items,
  now,
  emptyText = DEFAULT_EMPTY,
}: {
  items: TimelineItem[];
  now: Date;
  emptyText?: string;
}) {
  return (
    <PanelScroll>
      <TimelineStory
        items={items}
        timeZone={TEAM_TIMEZONE}
        now={now}
        marker={markerFor}
        stickyDays
        empty={emptyText}
      />
    </PanelScroll>
  );
}

/**
 * The panel: the title (and `actions` on its right), the reply box when
 * there is one, then the entries. From lg it's at most a screen tall and
 * its entries scroll inside, under sticky day labels.
 */
export function ActivityTimeline({
  items,
  now,
  title = "Activity",
  actions,
  composer,
  emptyText = DEFAULT_EMPTY,
  className,
}: {
  items: TimelineItem[];
  now: Date;
  title?: string;
  /** Header controls, top right. */
  actions?: ReactNode;
  /** The reply box, above the entries (the lead face). */
  composer?: ReactNode;
  emptyText?: string;
  className?: string;
}) {
  return (
    <GlassPanel
      title={title}
      aside={actions}
      className={cn(
        "overflow-hidden [--glass-fade:var(--glass)] lg:max-h-[calc(100svh-8rem)]",
        className
      )}
    >
      {composer}
      <ActivityStory items={items} now={now} emptyText={emptyText} />
    </GlassPanel>
  );
}
