import "server-only";

import { notImplemented } from "@/shared/lib/errors";
import type { InquiryPageVM, InquiryRow } from "./inquiry.types";

export async function listInquiries(_raw: unknown): Promise<{ rows: InquiryRow[]; total: number }> {
  throw notImplemented("features/inquiries/inquiries.data.ts#listInquiries");
}

export async function getInquiryPage(_id: string): Promise<InquiryPageVM> {
  throw notImplemented("features/inquiries/inquiries.data.ts#getInquiryPage");
}

/** Staff log an inquiry that came by phone, text, email or in person. */
export async function logInquiry(
  _raw: unknown
): Promise<{ inquiryId: string; customerId: string }> {
  throw notImplemented("features/inquiries/inquiries.data.ts#logInquiry");
}

export async function claimInquiry(_id: string): Promise<void> {
  throw notImplemented("features/inquiries/inquiries.data.ts#claimInquiry");
}

/** Null unassigns. */
export async function assignInquiry(_id: string, _userId: string | null): Promise<void> {
  throw notImplemented("features/inquiries/inquiries.data.ts#assignInquiry");
}

export async function recordInquiryReply(_raw: unknown): Promise<void> {
  throw notImplemented("features/inquiries/inquiries.data.ts#recordInquiryReply");
}

export async function addInquiryNote(_raw: unknown): Promise<void> {
  throw notImplemented("features/inquiries/inquiries.data.ts#addInquiryNote");
}

export async function closeInquiry(_raw: unknown): Promise<void> {
  throw notImplemented("features/inquiries/inquiries.data.ts#closeInquiry");
}

export async function reopenInquiry(_id: string): Promise<void> {
  throw notImplemented("features/inquiries/inquiries.data.ts#reopenInquiry");
}

export async function convertInquiry(_raw: unknown): Promise<{ tripId: string; number: number }> {
  throw notImplemented("features/inquiries/inquiries.data.ts#convertInquiry");
}
