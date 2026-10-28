import { NextResponse, type NextRequest } from "next/server";
import { getMoneyReportCsv } from "@/features/money/money.data";
import { UserFacingError } from "@/shared/lib/errors";

/** Money > Report's Export CSV (?month=YYYY-MM): the month's trips for the accountant. Admins only. */
export async function GET(request: NextRequest) {
  try {
    const { fileName, csv } = await getMoneyReportCsv(request.nextUrl.searchParams.get("month"));
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof UserFacingError) return new NextResponse(error.message, { status: error.status });
    console.error("[Money] CSV export failed", error);
    return new NextResponse("Couldn't build the CSV.", { status: 500 });
  }
}
