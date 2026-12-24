"use client";

import { useState } from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import type { CampaignChoice } from "@/features/marketing/marketing.types";
import { Button } from "@/shared/components/ui/button";
import { PostSheet } from "./PostSheet";

/** The Calendar's New post, beside its gold New campaign. It starts on today. */
export function NewPostButton({
  campaigns,
  readAt,
}: {
  campaigns: CampaignChoice[];
  /** When the page was read. */
  readAt: Date;
}) {
  const now = useNow(readAt);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="glass" size="pill" onClick={() => setOpen(true)}>
        New post
      </Button>
      {open ? (
        <PostSheet post={null} campaigns={campaigns} now={now} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
