import { MONEY_TAB_ACCESS } from "@/features/money/domain/money-tabs";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import { USE_ASSISTANT } from "./assistant/assistant-access";

/**
 * What each admin page's main door asks, for requirePage
 * (shared/lib/utils/auth-utils.ts): staff whose role holds none of a page's
 * list get the plain "not for your role" page instead of the page failing on
 * its door. A courtesy only: the doors still check for themselves, and each
 * entry names the door it follows, to keep the two in step. Admins and super
 * admins hold every one (page-access.test.ts). Pure.
 */
export type AdminPage =
  | "dashboard"
  | "assistant"
  | "boats"
  | "calendar"
  | "messages"
  | "money"
  | "people"
  | "mailingList"
  | "person"
  | "owner"
  | "settings"
  | "team"
  | "addOns"
  | "blog"
  | "campaigns"
  | "offers"
  | "editOffer"
  | "trips"
  | "newTrip"
  | "lead";

export const ADMIN_PAGE_ACCESS: Record<AdminPage, readonly PermissionRequest[]> = {
  // The day's work across every trip (its Upcoming trips reads them all). It has no
  // requirePage: someone whose role holds none of it is sent on to their own first page
  // (adminHomeFor: Marketing to Marketing > Calendar), since "not for your role" leads
  // back here.
  dashboard: [{ trip: ["view-all"] }],
  // The KOS Agent reads money: the admin portal, every trip and the economics.
  assistant: [USE_ASSISTANT],
  // listBoats, getBoatDetail.
  boats: [{ boat: ["edit"] }],
  // getFleetCalendar.
  calendar: [{ trip: ["view"] }],
  // The team's inbox and threads (chat-access: every trip's team side).
  messages: [{ trip: ["view-all"] }],
  // Any one of Money's tabs (MONEY_TAB_ACCESS); each tab loads on its own.
  money: Object.values(MONEY_TAB_ACCESS),
  // The Directory (listPeoplePage).
  people: [{ user: ["list"], customer: ["view"], owner: ["view"] }],
  // Marketing > Mailing list: the marketing email list (getContactSummary, listMarketingContacts).
  mailingList: [{ marketing: ["send"] }],
  // getPersonPage.
  person: [{ user: ["get"], customer: ["view"], trip: ["view-all"] }],
  // getOwnerAccount, and getOwnerFaceExtras, which the owner page needs as a whole.
  owner: [{ owner: ["view"], trip: ["view-all"] }],
  // Business rules, Regions, Automations, Automated emails: getPolicyForAdmin, getRegionsPage,
  // listAutomations, listAutomatedEmails.
  settings: [{ settings: ["view"] }],
  // Settings > Workspace members: getTeamPage (changing anything is team:manage, on the doors).
  team: [{ user: ["list"] }],
  // listAddOns.
  addOns: [{ boat: ["edit"] }],
  // listPosts, getPost.
  blog: [{ blog: ["edit"] }],
  // Marketing > Calendar (its social posts too), Campaigns and the welcome email:
  // getMarketingCalendar, getCampaignsPage, getCampaignEditor, getWelcomeEmail.
  campaigns: [{ marketing: ["send"] }],
  // Marketing > Offers, and one offer. Whoever sends campaigns reads them, without KOS's
  // money or the guests' trips (the door leaves those out); whoever may give a discount
  // sees it all.
  offers: [{ marketing: ["send"] }, { trip: ["discount"] }],
  // Making an offer and changing one: a code is a discount.
  editOffer: [{ trip: ["discount"] }],
  // getPipeline, getTripPage.
  trips: [{ trip: ["view"] }],
  // The composer (getComposerData).
  newTrip: [{ trip: ["create"] }],
  // getInquiryPage (assertInquiryAccess).
  lead: [{ inquiry: ["view"] }],
};
