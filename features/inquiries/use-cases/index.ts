/** The inquiry use cases and flows that doors and jobs call. */
export { submitInquiry, type SubmitInquiryInput } from "./submit-inquiry";
export { storeInboundEmail, type StoreInboundEmailInput } from "./store-inbound-email";
export { ingestMarketplaceEmailFlow } from "./ingest-marketplace-email.flow";
export { fetchReceivedEmailFlow } from "./fetch-received-email.flow";
export { claimInquiry } from "./claim-inquiry";
export { assignInquiry } from "./assign-inquiry";
export { replyToLead, type LeadReplyHow } from "./reply-to-lead";
export { addInquiryNote } from "./add-inquiry-note";
export { closeInquiry } from "./close-inquiry";
export { reopenInquiry } from "./reopen-inquiry";
export { convertInquiry } from "./convert-inquiry";
export { alertRepliesDueFlow } from "./alert-replies-due.flow";
