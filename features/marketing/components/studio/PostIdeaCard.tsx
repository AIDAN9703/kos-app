"use client";

import Image from "next/image";
import Link from "next/link";
import type { Idea } from "@/features/marketing/studio.types";
import type { PostIdea } from "@/features/marketing/studio.validation";
import { Button } from "@/shared/components/ui/button";
import { CopyButton } from "./CopyButton";
import { IdeaCard, type IdeaCardEvents } from "./IdeaCard";
import { calendarMonth } from "./studio-toasts";
import { postFacts } from "./studio-words";

/** A social post idea: its caption, and what to photograph or film. */
export function PostIdeaCard({
  idea,
  content,
  now,
  planning,
  onPlan,
  ...events
}: IdeaCardEvents & {
  idea: Idea;
  content: PostIdea;
  now: Date;
  /** It's being added to the calendar. */
  planning: boolean;
  onPlan: () => void;
}) {
  const { boatName, caption, imageUrl, title, visual } = content;
  return (
    <IdeaCard
      idea={idea}
      facts={[postFacts(content, now), boatName].filter(Boolean).join(" · ")}
      photo={
        imageUrl ? (
          <span className="relative block aspect-[8/5] w-full shrink-0 self-start overflow-hidden rounded-card bg-glass-strong @md:aspect-[4/5] @md:w-36">
            <Image
              src={imageUrl}
              alt=""
              fill
              // As tall as it's cropped, a wide photo is loaded at twice the box's width.
              sizes="(min-width: 768px) 288px, 100vw"
              unoptimized={!imageUrl.startsWith("https://ik.imagekit.io/")}
              className="object-cover"
            />
          </span>
        ) : null
      }
      used={idea.post ? "Added" : null}
      action={
        idea.post ? (
          <Button asChild variant="glass" size="pill-sm">
            <Link href={calendarMonth(idea.post.month)}>
              View in calendar<span className="sr-only">: {title}</span>
            </Link>
          </Button>
        ) : (
          <Button type="button" variant="glass" size="pill-sm" disabled={planning} onClick={onPlan}>
            {planning ? "Adding…" : "Add to calendar"}
            <span className="sr-only">: {title}</span>
          </Button>
        )
      }
      {...events}
    >
      <section>
        <div className="flex items-baseline justify-between gap-3">
          <h4 className="text-xs text-muted-foreground">Caption</h4>
          <CopyButton text={caption} what="caption" />
        </div>
        <p className="mt-1 text-sm leading-relaxed wrap-anywhere whitespace-pre-line">{caption}</p>
      </section>
      {visual ? (
        <section>
          <h4 className="text-xs text-muted-foreground">Visual direction</h4>
          <p className="mt-1 text-sm leading-relaxed text-pretty">{visual}</p>
        </section>
      ) : null}
    </IdeaCard>
  );
}
