"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { ChevronDown } from "lucide-react";
import {
  canCrop,
  croppedPhoto,
  PHOTO_SIZES,
  photoDownload,
  type PhotoSize,
} from "@/features/marketing/domain/photo-sizes";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Field } from "@/shared/components/ui/field";
import { useCopy } from "@/shared/lib/hooks/use-copy";
import { useToast } from "@/shared/lib/hooks/use-toast";

const SIZES = Object.keys(PHOTO_SIZES) as PhotoSize[];

/** What publishing a post by hand takes: its caption copied, and its image saved or handed over. */
export function PublishRow({
  caption,
  imageUrl,
  title,
  children,
}: {
  caption: string;
  imageUrl: string | null;
  /** The post's, for the name of the file. */
  title: string;
  /** Other ways to publish it, under the buttons. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 empty:hidden">
      {caption || imageUrl ? (
        <Field label="Publish">
          <div role="group" aria-label="Publish" className="flex flex-wrap gap-2">
            {caption ? <CopyCaptionButton caption={caption} /> : null}
            {imageUrl ? <DownloadImage url={imageUrl} title={title} /> : null}
            {imageUrl && canCrop(imageUrl) ? (
              <ShareImage key={imageUrl} url={imageUrl} caption={caption} />
            ) : null}
          </div>
        </Field>
      ) : null}
      {children}
    </div>
  );
}

function CopyCaptionButton({ caption }: { caption: string }) {
  const { copied, copy } = useCopy();
  return (
    <Button
      type="button"
      variant="glass"
      size="pill-sm"
      onClick={() =>
        void copy(caption, {
          title: "Caption not copied",
          description: "Select the text and copy it instead.",
        })
      }
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy caption"}</span>
    </Button>
  );
}

/** Each size with its crop beside it. A press saves it, and the page stays. */
function DownloadImage({ url, title }: { url: string; title: string }) {
  // Another host's photo can't be made a file: the browser would open it over the page.
  if (!canCrop(url)) {
    return (
      <Button asChild variant="glass" size="pill-sm">
        <a href={url} target="_blank" rel="noreferrer">
          Open image
        </a>
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="glass" size="pill-sm">
          Download image
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        {SIZES.map((size) => {
          const { label, width, height } = PHOTO_SIZES[size];
          return (
            <DropdownMenuItem key={size} asChild>
              <a href={photoDownload(url, size, title)} download>
                <span className="grid w-12 shrink-0 place-items-center">
                  <Image
                    src={croppedPhoto(url, size)}
                    alt=""
                    width={Math.round((48 * width) / height)}
                    height={48}
                    className="h-12 w-auto rounded-sm"
                  />
                </span>
                {label}
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {`${width} x ${height}`}
                </span>
              </a>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The phone's own share sheet, with the image and its caption. Only drawn on a phone that has one for files. */
function ShareImage({ url, caption }: { url: string; caption: string }) {
  const { toast } = useToast();
  const file = useShareFile(url);
  if (!file) return null;

  async function share(photo: File) {
    try {
      await navigator.share({ files: [photo], text: caption || undefined });
    } catch (error) {
      // Closed without picking an app.
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast({
        title: "Post not shared",
        description: "Download the image and copy the caption instead.",
        variant: "destructive",
      });
    }
  }

  return (
    <Button type="button" variant="glass" size="pill-sm" onClick={() => void share(file)}>
      Share
    </Button>
  );
}

/**
 * The image as a file the phone can share; null until there is one, and where there can't be.
 * Fetched ahead of the press: a phone won't open its share sheet for one that waited on the network.
 */
function useShareFile(url: string): File | null {
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    if (!("canShare" in navigator) || !window.matchMedia("(pointer: coarse)").matches) return;
    const stop = new AbortController();
    async function read() {
      const response = await fetch(croppedPhoto(url, "PORTRAIT"), { signal: stop.signal });
      if (!response.ok) return;
      const photo = new File([await response.blob()], "post.jpg", { type: "image/jpeg" });
      if (navigator.canShare({ files: [photo] })) setFile(photo);
    }
    // Without the image there's nothing to share, and the other two buttons still work.
    read().catch(() => {});
    return () => stop.abort();
  }, [url]);
  return file;
}
