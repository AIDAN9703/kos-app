import "server-only";

import { notImplemented } from "@/shared/lib/errors";

/** Rate-limited; no account needed. */
export async function submitGeneralInquiry(_raw: unknown): Promise<void> {
  throw notImplemented("features/inquiries/public-inquiry.data.ts#submitGeneralInquiry");
}

export async function submitTermCharterInquiry(_raw: unknown): Promise<void> {
  throw notImplemented("features/inquiries/public-inquiry.data.ts#submitTermCharterInquiry");
}

export async function submitContactForm(_raw: unknown): Promise<void> {
  throw notImplemented("features/inquiries/public-inquiry.data.ts#submitContactForm");
}

export async function submitBoatQuestion(_raw: unknown): Promise<void> {
  throw notImplemented("features/inquiries/public-inquiry.data.ts#submitBoatQuestion");
}
