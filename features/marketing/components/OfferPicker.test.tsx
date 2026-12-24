import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignOffer } from "@/features/marketing/marketing.types";

/** What the picker hands its list, to open it and pick from it as a browser would. */
let list: { value: string; onValueChange: (v: string) => void; onOpenChange: (o: boolean) => void };

// The real list is drawn in a portal, which a string render leaves out.
vi.mock("@/shared/components/ui/select", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Select: ({ children, ...props }: typeof list & { children?: ReactNode }) => {
      list = props;
      return <div>{children}</div>;
    },
    SelectContent: Part,
    SelectItem: ({ value, children }: { value: string; children?: ReactNode }) => (
      <div data-value={value}>{children}</div>
    ),
    SelectTrigger: Part,
    SelectValue: Part,
  };
});

const { OfferPicker } = await import("./OfferPicker");
const { AdminAccessProvider } = await import("@/shared/admin/components/AdminAccess");

// Noon on Tue, Dec 22, 2026 in Miami.
const NOW = new Date("2026-12-22T17:00:00Z");
const HOLIDAY: CampaignOffer = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "HOLIDAY",
  name: "Holiday 2026",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-20T05:00:00Z"),
  endsAt: new Date("2027-01-05T04:59:59Z"),
  status: "LIVE",
};

function picker(
  o: Partial<Parameters<typeof OfferPicker>[0]> = {},
  role: "admin" | "marketing" = "admin"
) {
  const onChange = vi.fn();
  const onCreate = vi.fn();
  const html = renderToStaticMarkup(
    <AdminAccessProvider roles={[role]}>
      <OfferPicker
        id="offer"
        offers={[HOLIDAY]}
        current={null}
        value={null}
        onChange={onChange}
        onCreate={onCreate}
        now={NOW}
        {...o}
      />
    </AdminAccessProvider>
  );
  return { html, onChange, onCreate };
}

describe("OfferPicker", () => {
  it("ends the list with New offer, for who may create one", () => {
    const values = (html: string) => [...html.matchAll(/data-value="([^"]+)"/g)].map((m) => m[1]);
    expect(values(picker().html)).toEqual(["none", HOLIDAY.id, "new"]);
    expect(values(picker({}, "marketing").html)).toEqual(["none", HOLIDAY.id]);
  });

  it("opens the form for New offer, and keeps what was picked", () => {
    const { onChange, onCreate } = picker({ value: HOLIDAY.id });
    list.onOpenChange(true);
    list.onValueChange("new");
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
    expect(list.value).toBe(HOLIDAY.id);
  });

  it("stays on the page when typing on the closed list lands on New offer", () => {
    const { onChange, onCreate } = picker();
    list.onValueChange("new");
    list.onOpenChange(true);
    list.onOpenChange(false);
    list.onValueChange("new");
    expect(onCreate).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("picks an offer, or none", () => {
    const { onChange } = picker();
    list.onValueChange(HOLIDAY.id);
    list.onValueChange("none");
    expect(onChange.mock.calls).toEqual([[HOLIDAY.id], [null]]);
  });

  it("tells who can't create one that there are none", () => {
    const none = "No offers are active. An admin can create one.";
    expect(picker({ offers: [] }, "marketing").html).toContain(none);
    expect(picker({ offers: [] }).html).not.toContain(none);
  });
});
