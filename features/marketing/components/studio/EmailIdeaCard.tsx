"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { offerButton } from "@/features/marketing/lib/campaign-email";
import { createCampaignFromIdea } from "@/features/marketing/studio.actions";
import type { Idea } from "@/features/marketing/studio.types";
import type { EmailIdea } from "@/features/marketing/studio.validation";
import { Button } from "@/shared/components/ui/button";
import { localDayWords } from "@/shared/domain/when-words";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { CampaignPicture } from "../campaign-picture";
import { CAMPAIGNS_PATH } from "../suite/suite-words";
import { CopyButton } from "./CopyButton";
import { IdeaCard, type IdeaCardEvents } from "./IdeaCard";
import { sayNotDone } from "./studio-toasts";
import { bodyWords, postFacts } from "./studio-words";

/**
 * An email campaign idea, short: who it's for, its subject line and how it starts. Show email opens
 * the rest, with its SMS and its two social posts.
 */
export function EmailIdeaCard({
  idea,
  content,
  now,
  sms,
  ...events
}: IdeaCardEvents & {
  idea: Idea;
  content: EmailIdea;
  now: Date;
  /** SMS can go with a campaign. */
  sms: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const { title, offerCode, posts } = content;
  const buttonText = content.buttonLabel ?? (offerCode ? offerButton(offerCode).label : null);

  async function create() {
    setCreating(true);
    const result = await createCampaignFromIdea(idea.id).catch(() => null);
    if (!result?.success || !result.data) {
      setCreating(false);
      return sayNotDone("Campaign not created", result?.error);
    }
    // Still "Creating…" until the campaign opens.
    router.push(`${CAMPAIGNS_PATH}/${result.data.campaignId}`);
    toast({
      title: "Campaign created",
      description:
        posts.length > 0
          ? `${plural(posts.length, "social post")} added to the calendar.`
          : undefined,
    });
  }

  return (
    <IdeaCard
      idea={idea}
      facts={[content.day && localDayWords(content.day, now), content.boatName]
        .filter(Boolean)
        .join(" · ")}
      used={idea.campaignId ? "Created" : null}
      action={
        idea.campaignId ? (
          <Button asChild variant="glass" size="pill-sm">
            <Link href={`${CAMPAIGNS_PATH}/${idea.campaignId}`}>
              View campaign<span className="sr-only">: {title}</span>
            </Link>
          </Button>
        ) : (
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            disabled={creating}
            onClick={() => void create()}
          >
            {creating ? "Creating…" : "Create campaign"}
            <span className="sr-only">: {title}</span>
          </Button>
        )
      }
      {...events}
    >
      <p className="text-sm text-pretty">{content.angle}</p>
      <dl id={bodyId} className="flex flex-col gap-3">
        <Part name="Subject line">
          <span className="font-semibold">{content.subject}</span>
        </Part>
        {open ? (
          <>
            <Part name="Preview text">{content.previewText}</Part>
            <Part name="Headline">{content.heading}</Part>
          </>
        ) : null}
        <Part name="Body">
          <span className={cn("block", open ? "whitespace-pre-line" : "line-clamp-2")}>
            {bodyWords(content.body)}
          </span>
        </Part>
        {open ? (
          <>
            {buttonText ? <Part name="Button text">{buttonText}</Part> : null}
            {content.imageUrl ? (
              <Part name="Image">
                <span className="mt-0.5 block overflow-hidden rounded-card">
                  <CampaignPicture url={content.imageUrl} size="band" />
                </span>
              </Part>
            ) : null}
            {sms && content.sms ? (
              <Part name="SMS" aside={<CopyButton text={content.sms} what="SMS" />}>
                {content.sms}
              </Part>
            ) : null}
            {posts.length > 0 ? (
              <Part name="Social posts">
                <ul className="mt-1 flex flex-col divide-y divide-glass-border border-y border-glass-border">
                  {posts.map((post, i) => (
                    <li key={i} className="py-3">
                      <span className="block font-semibold">{post.title}</span>
                      <span className="mt-0.5 block text-[13px] text-muted-foreground tabular-nums">
                        {postFacts(post, now)}
                      </span>
                      <span className="mt-1.5 block whitespace-pre-line">{post.caption}</span>
                    </li>
                  ))}
                </ul>
              </Part>
            ) : null}
          </>
        ) : null}
      </dl>
      <Button
        type="button"
        variant="link"
        className="self-start text-meta"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide email" : "Show email"}
        <span className="sr-only">: {title}</span>
      </Button>
    </IdeaCard>
  );
}

function Part({
  name,
  aside,
  children,
}: {
  name: string;
  /** Right of the name. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <dt className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
        {name}
        {aside}
      </dt>
      <dd className="mt-0.5 text-sm leading-relaxed wrap-anywhere">{children}</dd>
    </div>
  );
}
