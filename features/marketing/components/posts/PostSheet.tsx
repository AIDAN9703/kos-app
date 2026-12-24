"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { FORMAT_LABEL, postStatus } from "@/features/marketing/domain/social-posts";
import type { CampaignChoice, SocialPost } from "@/features/marketing/marketing.types";
import {
  CAPTION_MAX,
  POST_TITLE_MAX,
  socialPostSchema,
  VISUAL_MAX,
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
import { POST_FORMATS } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { focusField } from "../focus-field";
import { ImageField } from "../ImageField";
import { GenerateCaption } from "../studio/GenerateCaption";
import { TimeSelect } from "../TimeSelect";
import { BufferShare } from "./BufferShare";
import { ChannelPicker } from "./ChannelIcons";
import { PostActions } from "./PostActions";
import { PublishRow } from "./PublishRow";
import { useFocusBack } from "./use-focus-back";

/** A Select's value can't be empty. */
const NONE = "none";

type PostForm = Required<SocialPostInput>;
type FieldErrors = Partial<Record<keyof PostForm, string[]>>;

/** Each field's control, in the order they're on the sheet. */
const FIELD_ID: Record<keyof PostForm, string> = {
  title: "post-title",
  channels: "post-channels",
  format: "post-format",
  day: "post-day",
  minutes: "post-time",
  campaignId: "post-campaign",
  visual: "post-visual",
  caption: "post-caption",
  imageUrl: "post-image",
};
const FIELDS = Object.keys(FIELD_ID) as (keyof PostForm)[];

/**
 * A social post, new or to edit, in a side sheet. Someone publishes it in each app and marks it as
 * published here, or schedules it in Buffer, once KOS's account is connected. While Buffer has it,
 * it can only be read here.
 */
export function PostSheet({
  post,
  start,
  campaigns,
  now,
  onClose,
}: {
  /** The post being edited, as the page has it now; null for a new one. */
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
    format: post?.format ?? null,
    day: post?.day ?? start?.day ?? teamToday(now),
    minutes: post?.minutes ?? null,
    campaignId: post?.campaign?.id ?? start?.campaignId ?? null,
    visual: post?.visual ?? "",
    caption: post?.caption ?? "",
    imageUrl: post?.imageUrl ?? null,
  }));
  /** Marked here, before the page has read it again. */
  const [marked, setMarked] = useState<{ publishedAt: Date | null } | null>(null);
  const { publishedAt } = marked ?? post ?? { publishedAt: null };
  const [edited, setEdited] = useState(false);
  // Marking it published asks once the server answers, and reads what's true by then.
  const editedNow = useRef(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [writingCaption, setWritingCaption] = useState(false);
  /** What to check in a generated caption, until it's changed. */
  const [captionWarnings, setCaptionWarnings] = useState<string[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const errorOf = (field: keyof PostForm) => errors[field]?.[0] ?? null;

  const buffer = post?.buffer ?? null;
  const hold = buffer?.hold ?? null;

  // A new time set in Buffer moves the post while its sheet is open.
  const [planned, setPlanned] = useState({ day: post?.day, minutes: post?.minutes });
  if (
    post &&
    (hold !== null || !edited) &&
    (planned.day !== post.day || planned.minutes !== post.minutes)
  ) {
    const { day, minutes } = post;
    setPlanned({ day, minutes });
    setForm((f) => ({ ...f, day, minutes }));
  }

  function set(change: Partial<PostForm>) {
    setForm((f) => ({ ...f, ...change }));
    setEdited(true);
    editedNow.current = true;
    if (change.caption !== undefined) setCaptionWarnings([]);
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
    if (saving || hold) return;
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
      description={
        buffer
          ? "Schedule it in Buffer, or publish it in each app and mark it as published."
          : "For planning. Publish it in each app, then mark it as published."
      }
      submitLabel={post ? "Save changes" : "Create post"}
      savingLabel="Saving…"
      saving={saving}
      submitDisabled={uploading || writingCaption}
      // Someone scheduled it meanwhile: the notice says so already.
      error={hold ? null : error}
      notice={hold}
      hideSubmit={hold !== null}
      noValidate
      onSubmit={() => void submit()}
    >
      {post ? (
        <PostActions
          post={post}
          status={postStatus({ day: post.day, publishedAt, buffer }, teamToday(now))}
          held={hold !== null}
          onMarked={(published) => {
            setMarked({ publishedAt: published ? now : null });
            // With changes not saved yet the sheet stays, so none are lost.
            if (editedNow.current) return;
            toast({ title: published ? "Marked as published" : "Marked as not published" });
            onClose();
          }}
          onDeleted={onClose}
        />
      ) : null}
      <fieldset disabled={hold !== null} className="min-w-0 space-y-5">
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
        <Field label="Format" htmlFor={FIELD_ID.format} error={errorOf("format")}>
          <Select
            value={form.format ?? NONE}
            onValueChange={(picked) =>
              picked && set({ format: POST_FORMATS.find((f) => f === picked) ?? null })
            }
          >
            <SelectTrigger id={FIELD_ID.format}>
              <SelectValue>{form.format ? FORMAT_LABEL[form.format] : "Not set"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not set</SelectItem>
              {POST_FORMATS.map((f) => (
                <SelectItem key={f} value={f}>
                  {FORMAT_LABEL[f]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
            value={form.campaignId ?? NONE}
            onValueChange={(id) => id && set({ campaignId: id === NONE ? null : id })}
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
              <SelectItem value={NONE}>None</SelectItem>
              {campaigns.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Visual direction" htmlFor={FIELD_ID.visual} error={errorOf("visual")}>
          <Textarea
            id={FIELD_ID.visual}
            rows={2}
            value={form.visual}
            maxLength={VISUAL_MAX}
            placeholder="Wide shot of the bow at sunset, then guests on the flybridge"
            aria-invalid={!!errorOf("visual")}
            aria-describedby={`${FIELD_ID.visual}-message`}
            onChange={(e) => set({ visual: e.target.value })}
          />
        </Field>
        <Field
          label="Caption"
          htmlFor={FIELD_ID.caption}
          hint={captionWarnings.join(" ")}
          error={errorOf("caption")}
          aside={
            <GenerateCaption
              input={{
                title: form.title,
                channels: form.channels,
                format: form.format,
                visual: form.visual,
                day: form.day || null,
                campaignId: form.campaignId,
                imageUrl: form.imageUrl,
                caption: form.caption,
              }}
              hasCaption={form.caption.trim() !== ""}
              onCaption={(caption, warnings) => {
                set({ caption });
                setCaptionWarnings(warnings);
              }}
              onRefused={refuse}
              onWriting={setWritingCaption}
            />
          }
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
      </fieldset>
      <PublishRow caption={form.caption.trim()} imageUrl={form.imageUrl} title={form.title}>
        {post && buffer ? (
          <BufferShare
            post={post}
            shares={buffer.shares}
            edited={edited && hold === null}
            onMoved={onClose}
          />
        ) : null}
      </PublishRow>
    </FormSheet>
  );
}
