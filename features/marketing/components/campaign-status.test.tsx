import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BlogStatusChip } from "@/features/blog/components/admin/BlogStatusChip";
import { CampaignStatusBadge } from "./campaign-status";

/** A chip's markup without its word, to compare how two chips look. */
const look = (html: string) => html.replace(/>[^<]*</, "><");

describe("one status chip style for Marketing", () => {
  it("draws a campaign's status and a post's alike, word for word where they match", () => {
    const pairs = [
      [
        <CampaignStatusBadge key="c" status="SENT" />,
        <BlogStatusChip key="b" status="PUBLISHED" />,
      ],
      [
        <CampaignStatusBadge key="c" status="SCHEDULED" />,
        <BlogStatusChip key="b" status="SCHEDULED" />,
      ],
      [<CampaignStatusBadge key="c" status="DRAFT" />, <BlogStatusChip key="b" status="DRAFT" />],
    ] as const;
    for (const [campaign, post] of pairs) {
      expect(look(renderToStaticMarkup(campaign))).toBe(look(renderToStaticMarkup(post)));
    }
  });

  it("says the stored status in words, with no icon", () => {
    expect(renderToStaticMarkup(<CampaignStatusBadge status="SENT" />)).toMatch(/>Sent<\/span>$/);
    expect(renderToStaticMarkup(<CampaignStatusBadge status="SCHEDULED" />)).toMatch(
      />Scheduled<\/span>$/
    );
    expect(renderToStaticMarkup(<BlogStatusChip status="ARCHIVED" />)).toMatch(
      />Archived<\/span>$/
    );
    expect(renderToStaticMarkup(<CampaignStatusBadge status="DRAFT" />)).not.toMatch(/<svg/);
  });

  it("tells sent, scheduled and draft apart by tone", () => {
    const looks = new Set(
      (["SENT", "SCHEDULED", "DRAFT"] as const).map((s) =>
        look(renderToStaticMarkup(<CampaignStatusBadge status={s} />))
      )
    );
    expect(looks.size).toBe(3);
  });
});
