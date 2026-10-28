import { NextResponse } from "next/server";
import { insuranceDocumentLink } from "@/features/media/insurance-document.data";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

/**
 * GET /api/boats/[id]/insurance — opens the boat's insurance policy: a
 * redirect to a signed ImageKit link that expires in minutes. Admins and the
 * boat's owner account only (the door checks).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const response = NextResponse.redirect(await insuranceDocumentLink(id), 302);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return apiErrorFrom(error, "Couldn't open the policy.");
  }
}
