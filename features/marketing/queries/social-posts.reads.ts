import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { marketingCampaigns, socialPosts } from "@/database/schema";
import type { LocalDate } from "@/shared/domain/local-time";
import { campaignLabel } from "../domain/campaign-words";
import type { StoredPost } from "../marketing.types";

/** The social posts on Marketing's calendar. Not access-checked: the doors are. */

const p = socialPosts;
const c = marketingCampaigns;

/** The posts between two days, both included, or a campaign's: by day, then time. */
export async function listSocialPosts(
  q: Queryable,
  where: { from: LocalDate; to: LocalDate } | { campaignId: string }
): Promise<StoredPost[]> {
  const rows = await q
    .select({
      id: p.id,
      title: p.title,
      channels: p.channels,
      day: p.day,
      minutes: p.minutes,
      format: p.format,
      visual: p.visual,
      caption: p.caption,
      imageUrl: p.imageUrl,
      publishedAt: p.publishedAt,
      campaignId: c.id,
      name: c.name,
      subject: c.subject,
    })
    .from(p)
    .leftJoin(c, eq(c.id, p.campaignId))
    .where(
      "campaignId" in where
        ? eq(p.campaignId, where.campaignId)
        : and(gte(p.day, where.from), lte(p.day, where.to))
    )
    .orderBy(asc(p.day), sql`${p.minutes} ASC NULLS FIRST`, asc(p.createdAt));
  return rows.map(({ campaignId, name, subject, ...post }) => ({
    ...post,
    campaign:
      campaignId === null
        ? null
        : { id: campaignId, label: campaignLabel({ name: name ?? "", subject: subject ?? "" }) },
  }));
}
