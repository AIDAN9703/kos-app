import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { LocalDate } from "@/shared/domain/local-time";
import type {
  Channel,
  InquiryCloseReason,
  InquiryStatus,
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
  message: string | null;
  boatId: string | null;
  boatName: string | null;
  regionId: RegionId | null;
  preferredDate: LocalDate | null;
  guestCount: number | null;
  occasion: string | null;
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

export interface InquiryPageVM extends InquiryRow {
  timeline: TimelineItem[];
  canEdit: boolean;
  canAssign: boolean;
}
