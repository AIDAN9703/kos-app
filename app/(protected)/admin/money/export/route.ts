import { NextResponse, type NextRequest } from "next/server";
import { getFinancialsCsv } from "@/features/money/money.data";
import { UserFacingError } from "@/shared/lib/errors";

/**
 * Money > Financials' Export CSV (?period=2026-11|2026|all, ?region=): the period's trips for the
 * accountant. For whoever sees every trip and KOS's economics (getFinancialsCsv: trip:view-all
 * and trip:view-economics): admins, super admins and Finance.
 */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const { fileName, csv } = await getFinancialsCsv({
      period: params.get("period"),
      region: params.get("region"),
    });
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof UserFacingError)
      return new NextResponse(error.message, { status: error.status });
    console.error("[Money] CSV export failed", error);
    return new NextResponse("Couldn't build the CSV.", { status: 500 });
  }
}
