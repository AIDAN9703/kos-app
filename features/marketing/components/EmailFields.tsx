"use client";

import type { CampaignFields, EmailWords } from "@/features/marketing/marketing.types";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { ImageField } from "./ImageField";
import type { CampaignFieldId } from "./send-blockers";

/** The email's words, changed one at a time. */
export type SetWords = <K extends keyof EmailWords>(key: K, value: CampaignFields[K]) => void;

/** What an input says under it: why the last save was refused, or what Review and send found missing. */
export type FieldError = (id: CampaignFieldId) => string | null;

const IMAGE_ID: CampaignFieldId = "image";

/** An input's own props, and its message's, for one field. */
const said = (id: CampaignFieldId, error: string | null, hasHint = false) => ({
  id,
  "aria-invalid": error !== null,
  "aria-describedby": error || hasHint ? `${id}-message` : undefined,
});

/** An email's content, a campaign's or the welcome email's: every word of it, and its image. */
export function EmailFields({
  fields,
  button,
  set,
  errorOf,
  onUploading,
}: {
  fields: EmailWords;
  /** What stands in the empty button fields: the button the email gets by itself, or an example. */
  button: { label: string; url: string };
  set: SetWords;
  errorOf: FieldError;
  onUploading: (uploading: boolean) => void;
}) {
  return (
    <>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Subject line" htmlFor="subject" required error={errorOf("subject")}>
          <Input
            {...said("subject", errorOf("subject"))}
            value={fields.subject}
            onChange={(e) => set("subject", e.target.value)}
          />
        </Field>
        <Field
          label="Preview text"
          htmlFor="preview"
          hint="Shown after the subject line in the inbox."
          error={errorOf("preview")}
        >
          <Input
            {...said("preview", errorOf("preview"), true)}
            value={fields.previewText}
            onChange={(e) => set("previewText", e.target.value)}
          />
        </Field>
      </div>
      <Field label="Headline" htmlFor="heading" error={errorOf("heading")}>
        <Input
          {...said("heading", errorOf("heading"))}
          value={fields.heading}
          onChange={(e) => set("heading", e.target.value)}
        />
      </Field>
      <Field
        label="Body"
        htmlFor="body"
        error={errorOf("body")}
        hint="Supports {{first_name}}, **bold** and [links](https://…)."
      >
        <Textarea
          {...said("body", errorOf("body"), true)}
          rows={7}
          value={fields.body}
          onChange={(e) => set("body", e.target.value)}
          placeholder={"Hi {{first_name}},\n\nWrite your message here."}
          className="resize-y"
        />
      </Field>
      <ImageField
        id={IMAGE_ID}
        url={fields.imageUrl}
        error={errorOf("image")}
        onChange={(url) => set("imageUrl", url)}
        onUploading={onUploading}
      />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Button text" htmlFor="button-label" error={errorOf("button-label")}>
          <Input
            {...said("button-label", errorOf("button-label"))}
            value={fields.buttonLabel ?? ""}
            onChange={(e) => set("buttonLabel", e.target.value)}
            placeholder={button.label}
          />
        </Field>
        <Field label="Button link" htmlFor="button-url" error={errorOf("button-url")}>
          <Input
            {...said("button-url", errorOf("button-url"))}
            inputMode="url"
            value={fields.buttonUrl ?? ""}
            onChange={(e) => set("buttonUrl", e.target.value)}
            placeholder={button.url}
          />
        </Field>
      </div>
    </>
  );
}
