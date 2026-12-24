"use client";

import { useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { useToast } from "@/shared/lib/hooks/use-toast";

/** One image, for an email or a social post: uploaded here, and saved with the rest of its form. */
export function ImageField({
  id,
  url,
  error,
  onChange,
  onUploading,
}: {
  id: string;
  url: string | null;
  error: string | null;
  onChange: (url: string | null) => void;
  /** While it uploads there's no image to save yet, so its form waits. */
  onUploading: (uploading: boolean) => void;
}) {
  const { toast } = useToast();
  const [uploading, setUploading] = useState(false);

  function busy(is: boolean) {
    setUploading(is);
    onUploading(is);
  }

  async function upload(file: File) {
    busy(true);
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
      busy(false);
    }
  }

  return (
    <Field label="Image" error={error}>
      {url ? (
        <div className="relative overflow-hidden rounded-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- any uploaded URL, previewed as the email shows it */}
          <img src={url} alt="" className="h-40 w-full object-cover" />
          <Button
            id={id}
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
            id={id}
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
