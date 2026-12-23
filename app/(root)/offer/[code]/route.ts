import { redirect } from "next/navigation";

import { rememberCode } from "@/features/offers/remembered-code";

/**
 * GET /offer/HOLIDAY: the link in an email or a post. It remembers the code on this browser and
 * opens the boat search, where the slim line says what it gives, or that it's over. The code isn't
 * checked here, so the link never tells anyone which codes exist.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  await rememberCode((await params).code);
  redirect("/boats/search");
}
