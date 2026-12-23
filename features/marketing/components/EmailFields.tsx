"use client";

import { useState } from "react";
import { ImagePlus, X } from "lucide-react";
import type { CampaignFields } from "@/features/marketing/marketing.types";
import { offerPath } from "@/features/offers/domain/offer-rules";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { CampaignFieldId } from "./send-blockers";

/** The draft's fields, changed one at a time (useCampaignAutosave). */
export type SetField = <K extends keyof CampaignFields>(key: K, value: CampaignFields[K]) => void;

/** What an input says under it: why the last save was refused, or what Review and send found missing. */
export type FieldError = (id: CampaignFieldId) => string | null;

/** An input's own props, and its message's, for one field. */
const said = (id: CampaignFieldId, error: string | null, hasHint = false) => ({
  id,
  "aria-invalid": error !== null,
  "aria-describedby": error || hasHint ? `${id}-message` : undefined,
});

const IMAGE_ID: CampaignFieldId = "image";

/** The image over the headline: uploaded here, and saved with the draft like any other field. */
function ImageField({
  url,
  error,
  onChange,
}: {
  url: string | null;
  error: string | null;
  onChange: (url: string | null) => void;
}) {
  const { toast } = useToast();
  const [uploading, setUploading] = useState(false);

  async function upload(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("type", "marketing");
      const res = await fetch("/api/upload", { method: "POST", body: form });
      if (!res.ok) throw new Error();
      onChange(((await res.json()) as { url: string }).url);
    } catch {
      toast({
        title: "Image not uploaded",
        description: "Try again, or select another image.",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  }

  return (
    <Field label="Image" error={error}>
      {url ? (
        <div className="relative overflow-hidden rounded-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- any uploaded URL, previewed as the email shows it */}
          <img src={url} alt="" className="h-40 w-full object-cover" />
          <Button
            id={IMAGE_ID}
            type="button"
            variant="glass"
            size="icon-round"
            aria-label="Remove image"
            onClick={() => onChange(null)}
            // Solid enough to see on any photo.
            className="absolute top-2 right-2 bg-background/80 hover:bg-background"
          >
            <X className="size-4" />
          </Button>
        </div>
      ) : (
        <label className="flex h-14 cursor-pointer items-center justify-center gap-2 rounded-card border border-dashed border-input text-sm font-medium hover:border-foreground/60 has-focus-visible:border-ring has-focus-visible:ring-1 has-focus-visible:ring-ring">
          <ImagePlus className="size-4" aria-hidden />
          <span role="status">{uploading ? "Uploading…" : "Upload image"}</span>
          <input
            id={IMAGE_ID}
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = "";
            }}
          />
        </label>
      )}
    </Field>
  );
}

/** A draft's content: every word of the email, and its image. */
export function EmailFields({
  fields,
  offerCode,
  set,
  errorOf,
}: {
  fields: CampaignFields;
  /** The picked offer's: with no button typed, the email's button opens the site with it. */
  offerCode: string | null;
  set: SetField;
  errorOf: FieldError;
}) {
  return (
    <>
      <Field label="Subject line" htmlFor="subject" error={errorOf("subject")}>
        <Input
          {...said("subject", errorOf("subject"))}
          value={fields.subject}
          onChange={(e) => set("subject", e.target.value)}
          placeholder="Summer on the water starts now"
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
          placeholder="Long days, calm water and open dates in June"
        />
      </Field>
      <ImageField
        url={fields.imageUrl}
        error={errorOf("image")}
        onChange={(url) => set("imageUrl", url)}
      />
      <Field label="Headline" htmlFor="heading" error={errorOf("heading")}>
        <Input
          {...said("heading", errorOf("heading"))}
          value={fields.heading}
          onChange={(e) => set("heading", e.target.value)}
          placeholder="Your summer charter is waiting"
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
          rows={9}
          value={fields.body}
          onChange={(e) => set("body", e.target.value)}
          placeholder={"Hi {{first_name}},\n\nWrite your message here."}
          className="resize-y"
        />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Button text" htmlFor="button-label" error={errorOf("button-label")}>
          <Input
            {...said("button-label", errorOf("button-label"))}
            value={fields.buttonLabel ?? ""}
            onChange={(e) => set("buttonLabel", e.target.value)}
            placeholder={offerCode ? `Book with ${offerCode}` : "Book your trip"}
          />
        </Field>
        <Field label="Button link" htmlFor="button-url" error={errorOf("button-url")}>
          <Input
            {...said("button-url", errorOf("button-url"))}
            inputMode="url"
            value={fields.buttonUrl ?? ""}
            onChange={(e) => set("buttonUrl", e.target.value)}
            placeholder={`https://www.kosyachts.com${offerCode ? offerPath(offerCode) : "/boats/search"}`}
          />
        </Field>
      </div>
    </>
  );
}
