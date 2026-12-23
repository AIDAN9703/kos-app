"use client";

import { useState } from "react";
import { ImagePlus, X } from "lucide-react";
import type { CampaignFields } from "@/features/marketing/marketing.types";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { CampaignFieldId } from "./send-blockers";

/** The draft's fields, changed one at a time (useCampaignAutosave). */
export type SetField = <K extends keyof CampaignFields>(key: K, value: CampaignFields[K]) => void;

/** What the server said of a field when it refused the last save. */
export type FieldError = (key: keyof CampaignFields) => string | null;

/** An input's own props, and its message's, for one field. */
const said = (id: CampaignFieldId, error: string | null, hasHint = false) => ({
  id,
  "aria-invalid": error !== null,
  "aria-describedby": error || hasHint ? `${id}-message` : undefined,
});

const IMAGE_ID: CampaignFieldId = "image";

/** The picture over the message: uploaded here, and saved with the draft like any other field. */
function PictureField({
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
        title: "The picture didn't upload",
        description: "Try again, or pick another one.",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  }

  return (
    <Field label="Picture" optional error={error}>
      {url ? (
        <div className="relative overflow-hidden rounded-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- any uploaded URL, previewed as the email shows it */}
          <img src={url} alt="" className="h-40 w-full object-cover" />
          <Button
            id={IMAGE_ID}
            type="button"
            variant="glass"
            size="icon-round"
            aria-label="Remove the picture"
            onClick={() => onChange(null)}
            className="absolute top-2 right-2"
          >
            <X className="size-4" />
          </Button>
        </div>
      ) : (
        <label className="flex h-14 cursor-pointer items-center justify-center gap-2 rounded-card border border-dashed border-input text-body font-semibold hover:border-foreground/60 has-focus-visible:border-ring has-focus-visible:ring-1 has-focus-visible:ring-ring">
          <ImagePlus className="size-4" aria-hidden />
          <span role="status">{uploading ? "Uploading…" : "Add a picture"}</span>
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

/** The third step of a draft: every word and picture of the email. */
export function EmailFields({
  fields,
  offerCode,
  set,
  errorOf,
}: {
  fields: CampaignFields;
  /** The picked offer's: with no button typed, the email's button books with it. */
  offerCode: string | null;
  set: SetField;
  errorOf: FieldError;
}) {
  return (
    <>
      <Field label="Subject" htmlFor="subject" error={errorOf("subject")}>
        <Input
          {...said("subject", errorOf("subject"))}
          value={fields.subject}
          onChange={(e) => set("subject", e.target.value)}
          placeholder="Summer on the water starts now"
        />
      </Field>
      <Field
        label="The line after the subject"
        htmlFor="preview"
        optional
        hint="Inboxes show it before the email is opened."
        error={errorOf("previewText")}
      >
        <Input
          {...said("preview", errorOf("previewText"), true)}
          value={fields.previewText}
          onChange={(e) => set("previewText", e.target.value)}
          placeholder="Long days, calm water and open dates in June"
        />
      </Field>
      <PictureField
        url={fields.imageUrl}
        error={errorOf("imageUrl")}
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
        label="Message"
        htmlFor="body"
        error={errorOf("body")}
        hint={
          <>
            An empty line starts a new paragraph. {"{{first_name}}"} becomes their name, **words**
            go bold, and [words](https://…) make a link.
          </>
        }
      >
        <Textarea
          {...said("body", errorOf("body"), true)}
          rows={11}
          value={fields.body}
          onChange={(e) => set("body", e.target.value)}
          placeholder={"Hi {{first_name}},\n\nWrite your message here."}
          className="resize-y"
        />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Words on the button"
          htmlFor="button-label"
          optional
          hint={offerCode ? `Left empty, it says “Book with ${offerCode}”.` : undefined}
          error={errorOf("buttonLabel")}
        >
          <Input
            {...said("button-label", errorOf("buttonLabel"), offerCode !== null)}
            value={fields.buttonLabel ?? ""}
            onChange={(e) => set("buttonLabel", e.target.value)}
            placeholder={offerCode ? `Book with ${offerCode}` : "Book your trip"}
          />
        </Field>
        <Field label="The page it opens" htmlFor="button-url" optional error={errorOf("buttonUrl")}>
          <Input
            {...said("button-url", errorOf("buttonUrl"))}
            inputMode="url"
            value={fields.buttonUrl ?? ""}
            onChange={(e) => set("buttonUrl", e.target.value)}
            placeholder="https://www.kosyachts.com/boats/search"
          />
        </Field>
      </div>
    </>
  );
}
