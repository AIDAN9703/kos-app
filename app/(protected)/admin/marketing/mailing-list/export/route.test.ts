import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";

/**
 * The download's route: a door only. It hands the page's query to
 * exportMarketingContacts (which checks access and logs the download), serves
 * the file, says a refusal in words, and never starts from another site's link.
 */
const exportMarketingContacts = vi.hoisted(() => vi.fn());
vi.mock("@/features/marketing/marketing.data", () => ({ exportMarketingContacts }));

const { GET } = await import("./route");

const request = (query: string, site = "same-origin") =>
  new NextRequest(`https://kos.test/admin/marketing/mailing-list/export${query}`, {
    headers: { "sec-fetch-site": site },
  });

beforeEach(() => {
  exportMarketingContacts.mockReset();
});

describe("GET /admin/marketing/mailing-list/export", () => {
  it("serves the list as the screen filters it, as a file to save", async () => {
    exportMarketingContacts.mockResolvedValue({
      fileName: "kos-mailing-list-2026-12-22.csv",
      csv: "Email\r\nrobin@guests.test\r\n",
      rows: 1,
    });
    const response = await GET(request("?search=robin&source=staff&filter=subscribed"));
    expect(exportMarketingContacts).toHaveBeenCalledWith({
      search: "robin",
      list: "staff",
      filter: "subscribed",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="kos-mailing-list-2026-12-22.csv"'
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-people-count")).toBe("1");
    expect(await response.text()).toBe("Email\r\nrobin@guests.test\r\n");
  });

  it("opens from the page, or typed in, but never from another site's link", async () => {
    exportMarketingContacts.mockResolvedValue({ fileName: "f.csv", csv: "", rows: 0 });
    expect((await GET(request("", "none"))).status).toBe(200);
    const refused = await GET(request("", "cross-site"));
    expect(refused.status).toBe(403);
    expect(await refused.text()).toBe("Export contacts from the Mailing list page.");
    expect(exportMarketingContacts).toHaveBeenCalledTimes(1);
  });

  it("says a refusal in words, with its status", async () => {
    exportMarketingContacts.mockRejectedValue(new AccessDenied());
    const denied = await GET(request(""));
    expect(denied.status).toBe(403);
    exportMarketingContacts.mockRejectedValue(new UserFacingError("Pick a list first."));
    const narrowed = await GET(request(""));
    expect(narrowed.status).toBe(400);
    expect(await narrowed.text()).toBe("Pick a list first.");
  });

  it("keeps anything else to the server log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    exportMarketingContacts.mockRejectedValue(new Error("connection refused at 10.0.0.1"));
    const failed = await GET(request(""));
    expect(failed.status).toBe(500);
    expect(await failed.text()).toBe("The file couldn't be created. Try again.");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
