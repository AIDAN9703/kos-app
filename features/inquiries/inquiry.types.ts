import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { LocalDate } from "@/shared/domain/local-time";
import type {
  Channel,
  InquiryCloseReason,
  InquiryStatus,
  PreferredTimeOfDay,
  RegionId,
  WebsiteForm,
} from "@/shared/domain/values";

/** An inquiry with its customer, boat and staff names, as lists and pages read it. */
export interface InquiryRow {
  id: string;
  status: InquiryStatus;
  channel: Channel;
  websiteForm: WebsiteForm | null;
  customerId: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  /** Agreed to texts and hasn't sent STOP (rule 14.1). */
  customerCanText: boolean;
  message: string | null;
  boatId: string | null;
  boatName: string | null;
  /** The boat's main photo, for the lead's header. */
  boatImage: string | null;
  regionId: RegionId | null;
  preferredDate: LocalDate | null;
  dateFlexible: boolean;
  preferredTimeOfDay: PreferredTimeOfDay | null;
  durationHours: number | null;
  durationDays: number | null;
  guestCount: number | null;
  occasion: string | null;
  destination: string | null;
  budgetCents: number | null;
  staffUserId: string | null;
  staffName: string | null;
  firstRepliedAt: Date | null;
  /** created_at + RULES.inquiryReplyHours (rule 5.3). */
  replyDueAt: Date;
  /** Not replied to and past replyDueAt. */
  overdue: boolean;
  convertedTripId: string | null;
  closeReason: InquiryCloseReason | null;
  createdAt: Date;
}

export interface InquiryFilters {
  status?: InquiryStatus[];
  /** "me", "unassigned", or a staff user id. */
  staff?: "me" | "unassigned" | string;
  channel?: Channel;
  text?: string;
  page: number;
  pageSize: number;
}

/**
 * Which rows a staff member sees: a broker their own and the unassigned ones; an admin all (section
 * 9).
 */
export interface StaffScope {
  userId: string;
  viewAll: boolean;
}

/** The lead face (PORTALS 9.3). */
export interface InquiryPageVM extends InquiryRow {
  timeline: TimelineItem[];
  /** Close, reopen, notes, Build the trip: theirs, or any for an admin. */
  canEdit: boolean;
  /** Reply: theirs or an unassigned one (replying claims it), or any for an admin. */
  canReply: boolean;
  canAssign: boolean;
  viewerId: string;
  /** Where the viewer works: admins in /admin, brokers in /brokers. */
  portal: "admin" | "broker";
}
