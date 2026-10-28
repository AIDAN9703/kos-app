import { getMyStatement } from "@/features/owner-dashboard/owner.data";
import { statementFileName } from "@/features/owner-dashboard/statement-months";
import { renderEmail } from "@/features/messaging/templates";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

/**
 * GET /owner/earnings/statement?month=2026-10 — Earnings' "Download a monthly
 * statement" (PORTALS 9.12): the statement KOS emails on the 1st, as a page
 * to keep or print. The door checks it's the Owner role of the owner being
 * looked at; an admin in "Open as owner" may download it too.
 */
export async function GET(request: Request) {
  try {
    const month = new URL(request.url).searchParams.get("month");
    const statement = await getMyStatement(month);
    const { html } = renderEmail("owner.monthly_statement", statement);
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": `attachment; filename="${statementFileName(statement.month)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return apiErrorFrom(error, "Couldn't make that statement.");
  }
}
