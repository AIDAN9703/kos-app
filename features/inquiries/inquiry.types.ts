import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { LocalDate } from "@/shared/domain/local-time";
import type {
  BookingSource,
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
  source: BookingSource;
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
  source?: BookingSource;
  text?: string;
  page: number;
  pageSize: number;
}

/** Which rows a staff member sees: a broker only their own; an admin all (section 9). */
export interface StaffScope {
  userId: string;
  viewAll: boolean;
}

/** The lead face (PORTALS 9.3). */
export interface InquiryPageVM extends InquiryRow {
  timeline: TimelineItem[];
  /** Reply, close, reopen, notes (inquiry:edit); not on a lead whose trip the viewer can't open. */
  canEdit: boolean;
  /** Build the trip: an open lead they may edit, whose guest a broker still has as their client. */
  canBuild: boolean;
  canAssign: boolean;
  viewerId: string;
  /** Where the viewer works: admins in /admin, brokers in /brokers. */
  portal: "admin" | "broker";
}
