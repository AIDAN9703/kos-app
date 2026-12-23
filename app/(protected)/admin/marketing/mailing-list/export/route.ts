import { NextResponse, type NextRequest } from "next/server";
import { exportFilterFrom } from "@/features/marketing/lib/contact-export";
import { exportMarketingContacts } from "@/features/marketing/marketing.data";
import { UserFacingError } from "@/shared/lib/errors";

/**
 * Mailing list > Export contacts (?search=, ?source=, ?filter=, the page's
 * own query): the list as the screen filters it. For whoever runs the list
 * (exportMarketingContacts checks marketing:send): Marketing, admins and
 * super admins. Each download is logged on whoever made it.
 *
 * A link from another site never starts one (Sec-Fetch-Site: cross-site): it
 * would be logged as the viewer's download without their asking.
 */
export async function GET(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return new NextResponse("Export contacts from the Mailing list page.", { status: 403 });
  }
  try {
    const { fileName, csv, rows } = await exportMarketingContacts(
      exportFilterFrom(request.nextUrl.searchParams)
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
        "X-People-Count": String(rows),
      },
    });
  } catch (error) {
    if (error instanceof UserFacingError)
      return new NextResponse(error.message, { status: error.status });
    console.error("[Marketing] mailing list download failed", error);
    return new NextResponse("The file couldn't be created. Try again.", { status: 500 });
  }
}
