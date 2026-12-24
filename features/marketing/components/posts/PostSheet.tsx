"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { postStatus } from "@/features/marketing/domain/social-posts";
import type { CampaignChoice, SocialPost } from "@/features/marketing/marketing.types";
import {
  CAPTION_MAX,
  POST_TITLE_MAX,
  socialPostSchema,
  type SocialPostInput,
} from "@/features/marketing/marketing.validation";
import { createSocialPost, saveSocialPost } from "@/features/marketing/social-posts.actions";
import { FormSheet } from "@/shared/components/FormSheet";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { teamToday, type LocalDate } from "@/shared/domain/local-time";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { focusField } from "../focus-field";
import { ImageField } from "../ImageField";
import { TimeSelect } from "../TimeSelect";
import { ChannelPicker } from "./ChannelIcons";
import { CopyCaption } from "./CopyCaption";
import { PostActions } from "./PostActions";
import { useFocusBack } from "./use-focus-back";

const NO_CAMPAIGN = "none";

type PostForm = Required<SocialPostInput>;
type FieldErrors = Partial<Record<keyof PostForm, string[]>>;

/** Each field's control, in the order they're on the sheet. */
const FIELD_ID: Record<keyof PostForm, string> = {
  title: "post-title",
  channels: "post-channels",
  day: "post-day",
  minutes: "post-time",
  campaignId: "post-campaign",
  caption: "post-caption",
  imageUrl: "post-image",
};
const FIELDS = Object.keys(FIELD_ID) as (keyof PostForm)[];

/**
 * A social post, new or to edit, in a side sheet. KOS doesn't publish it: someone does, in each
 * app, and marks it as published here.
 */
export function PostSheet({
  post,
  start,
  campaigns,
  now,
  onClose,
}: {
  /** The post being edited; null for a new one. */
  post: SocialPost | null;
  /** What a new one starts with. */
  start?: { day?: LocalDate; campaignId?: string };
  /** The campaigns it can be part of. */
  campaigns: CampaignChoice[];
  now: Date;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  useFocusBack();
  const [form, setForm] = useState<PostForm>(() => ({
    title: post?.title ?? "",
    channels: post?.channels ?? [],
    day: post?.day ?? start?.day ?? teamToday(now),
    minutes: post?.minutes ?? null,
    campaignId: post?.campaign?.id ?? start?.campaignId ?? null,
    caption: post?.caption ?? "",
    imageUrl: post?.imageUrl ?? null,
  }));
  const [publishedAt, setPublishedAt] = useState(post?.publishedAt ?? null);
  // A ref: marking it published asks once the server answers, and reads what's true by then.
  const edited = useRef(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const errorOf = (field: keyof PostForm) => errors[field]?.[0] ?? null;

  function set(change: Partial<PostForm>) {
    setForm((f) => ({ ...f, ...change }));
    edited.current = true;
    const fixed = Object.fromEntries(Object.keys(change).map((field) => [field, undefined]));
    setErrors((e) => ({ ...e, ...fixed }));
    setError(null);
  }

  /** Says what's wrong under each field, with the cursor in the first one. */
  function refuse(wrong: FieldErrors) {
    flushSync(() => setErrors(wrong));
    const first = FIELDS.find((field) => wrong[field]);
    if (first) focusField(FIELD_ID[first]);
  }

  async function submit() {
    if (saving) return;
    setError(null);
    const checked = socialPostSchema.safeParse(form);
    if (!checked.success) return refuse(z.flattenError(checked.error).fieldErrors);
    setSaving(true);
    const result = await (
      post ? saveSocialPost(post.id, checked.data) : createSocialPost(checked.data)
    ).catch(() => null);
    setSaving(false);
    if (!result?.success) {
      if (result?.fieldErrors) return refuse(result.fieldErrors);
      // The post may be gone, or changed by someone else.
      router.refresh();
      return setError(result?.error ?? "Couldn't reach the server. Try again.");
    }
    toast({ title: post ? "Post saved" : "Post created" });
    onClose();
    router.refresh();
  }

  const campaign = campaigns.find((c) => c.id === form.campaignId);
  return (
    <FormSheet
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={post ? "Edit post" : "New post"}
      description="For planning. Publish it in each app, then mark it as published."
      submitLabel={post ? "Save changes" : "Create post"}
      savingLabel="Saving…"
      saving={saving}
      submitDisabled={uploading}
      error={error}
      noValidate
      onSubmit={() => void submit()}
    >
      {post ? (
        <PostActions
          post={post}
          status={postStatus({ day: post.day, publishedAt }, teamToday(now))}
          onMarked={(published) => {
            setPublishedAt(published ? now : null);
            // With changes not saved yet the sheet stays, so none are lost.
            if (edited.current) return;
            toast({ title: published ? "Marked as published" : "Marked as not published" });
            onClose();
          }}
          onDeleted={onClose}
        />
      ) : null}
      <Field label="Title" htmlFor={FIELD_ID.title} required error={errorOf("title")}>
        <Input
          id={FIELD_ID.title}
          value={form.title}
          maxLength={POST_TITLE_MAX}
          autoComplete="off"
          placeholder="Sunset charter reel"
          aria-required
          aria-invalid={!!errorOf("title")}
          aria-describedby={`${FIELD_ID.title}-message`}
          onChange={(e) => set({ title: e.target.value })}
        />
      </Field>
      <Field label="Channels" htmlFor={FIELD_ID.channels} required error={errorOf("channels")}>
        <ChannelPicker
          id={FIELD_ID.channels}
          value={form.channels}
          invalid={!!errorOf("channels")}
          onChange={(channels) => set({ channels })}
        />
      </Field>
      <div className="grid grid-cols-2 items-start gap-4">
        <Field label="Date" htmlFor={FIELD_ID.day} error={errorOf("day")}>
          <DatePicker
            id={FIELD_ID.day}
            value={form.day}
            invalid={!!errorOf("day")}
            aria-describedby={`${FIELD_ID.day}-message`}
            onChange={(day) => set({ day })}
          />
        </Field>
        <Field label="Time" htmlFor={FIELD_ID.minutes} error={errorOf("minutes")}>
          <TimeSelect
            id={FIELD_ID.minutes}
            value={form.minutes}
            none="No time"
            invalid={!!errorOf("minutes")}
            onChange={(minutes) => set({ minutes })}
          />
        </Field>
      </div>
      <Field label="Campaign" htmlFor={FIELD_ID.campaignId} error={errorOf("campaignId")}>
        <Select
          value={form.campaignId ?? NO_CAMPAIGN}
          onValueChange={(id) => id && set({ campaignId: id === NO_CAMPAIGN ? null : id })}
        >
          <SelectTrigger
            id={FIELD_ID.campaignId}
            aria-invalid={!!errorOf("campaignId")}
            aria-describedby={`${FIELD_ID.campaignId}-message`}
          >
            {/* The words as children: Radix fills SelectValue only after hydration. */}
            <SelectValue>{campaign?.label ?? "None"}</SelectValue>
          </SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-2rem)]">
            <SelectItem value={NO_CAMPAIGN}>None</SelectItem>
            {campaigns.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field
        label="Caption"
        htmlFor={FIELD_ID.caption}
        error={errorOf("caption")}
        aside={form.caption.trim() ? <CopyCaption caption={form.caption.trim()} /> : null}
      >
        <Textarea
          id={FIELD_ID.caption}
          rows={6}
          value={form.caption}
          maxLength={CAPTION_MAX}
          aria-invalid={!!errorOf("caption")}
          aria-describedby={`${FIELD_ID.caption}-message`}
          onChange={(e) => set({ caption: e.target.value })}
        />
      </Field>
      <ImageField
        id={FIELD_ID.imageUrl}
        url={form.imageUrl}
        error={errorOf("imageUrl")}
        onChange={(imageUrl) => set({ imageUrl })}
        onUploading={setUploading}
      />
    </FormSheet>
  );
}
