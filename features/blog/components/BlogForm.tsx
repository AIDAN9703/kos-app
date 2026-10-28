"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { z } from "zod";
import { ImagePlus, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { BLOG_CATEGORY_LABELS } from "@/features/blog/blog.constants";
import { createBlogPost, updateBlogPost } from "@/features/blog/actions/admin-blog-actions";
import type { BlogPostInput } from "@/features/blog/blog.validation";
import type { BlogDetails, BlogStatus } from "@/features/blog/blog.types";
import { useToast } from "@/shared/lib/hooks/use-toast";

// Validation schema
const blogFormSchema = z.object({
  title: z.string().min(1, "Title is required").max(200, "Title must be under 200 characters"),
  slug: z
    .string()
    .min(1, "Slug is required")
    .max(100, "Slug must be under 100 characters")
    .regex(/^[a-z0-9-]+$/, "Slug must only contain lowercase letters, numbers, and hyphens"),
  excerpt: z
    .string()
    .min(1, "Excerpt is required")
    .max(500, "Excerpt must be under 500 characters"),
  content: z.string().min(1, "Content is required"),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED", "SCHEDULED"]),
  category: z.enum([
    "FLEET_NEWS",
    "CONSERVATION",
    "TIPS_ADVICE",
    "CASE_STUDY",
    "COMPANY_NEWS",
    "SAFETY",
    "EVENTS",
  ]),
  author: z
    .string()
    .min(1, "Author is required")
    .max(100, "Author name must be under 100 characters"),
  isFeatured: z.boolean(),
  featuredImage: z.string().optional(),
  imageAlt: z.string().optional(),
  metaTitle: z.string().max(60, "Meta title should be under 60 characters").optional(),
  metaDescription: z
    .string()
    .max(160, "Meta description should be under 160 characters")
    .optional(),
  publishedAt: z.string().optional(),
  scheduledFor: z.string().optional(),
});

type BlogFormData = z.infer<typeof blogFormSchema>;
type TextName =
  | "title"
  | "slug"
  | "excerpt"
  | "content"
  | "author"
  | "imageAlt"
  | "metaTitle"
  | "metaDescription"
  | "publishedAt"
  | "scheduledFor";

interface BlogFormProps {
  mode: "create" | "edit";
  initialData?: BlogDetails;
}

const categoryOptions = Object.entries(BLOG_CATEGORY_LABELS).map(([value, label]) => ({
  value,
  label,
}));

/**
 * A stored instant as a datetime-local value ("2026-11-21T14:30") on the
 * browser's clock. Saving reads the value back with `new Date(value)`, which
 * is local time too, so the time survives a save unchanged.
 */
function toLocalInput(instant: Date | string | null | undefined): string {
  return instant ? format(new Date(instant), "yyyy-MM-dd'T'HH:mm") : "";
}

const STATUS_OPTIONS: { value: BlogStatus; label: string }[] = [
  { value: "DRAFT", label: "Draft" },
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "PUBLISHED", label: "Published" },
  { value: "ARCHIVED", label: "Archived" },
];

/**
 * Writing or editing a news post: the words on the left; publishing, the
 * image and the search-engine text on the right; Cancel and Save pinned at
 * the bottom.
 */
export default function BlogForm({ mode, initialData }: BlogFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);

  const form = useForm<BlogFormData>({
    resolver: zodResolver(blogFormSchema),
    defaultValues: {
      title: initialData?.title || "",
      slug: initialData?.slug || "",
      excerpt: initialData?.excerpt || "",
      content: initialData?.content || "",
      status: initialData?.status || "DRAFT",
      category: initialData?.category || "COMPANY_NEWS",
      author: initialData?.author || "KOS Team",
      isFeatured: initialData?.isFeatured || false,
      featuredImage: initialData?.featuredImage || "",
      imageAlt: initialData?.imageAlt || "",
      metaTitle: initialData?.metaTitle || "",
      metaDescription: initialData?.metaDescription || "",
      publishedAt: toLocalInput(initialData?.publishedAt),
      scheduledFor: toLocalInput(initialData?.scheduledFor),
    },
  });

  const { errors, defaultValues } = form.formState;
  /** A registered text field that also carries its starting value in the server HTML, so it isn't blank before the page wakes up. */
  const text = (name: TextName) => ({
    ...form.register(name),
    defaultValue: defaultValues?.[name],
  });
  const watchedStatus = form.watch("status");
  const featuredImage = form.watch("featuredImage");
  const slug = form.watch("slug");
  const excerptLength = form.watch("excerpt")?.length || 0;
  const metaTitleLength = form.watch("metaTitle")?.length || 0;
  const metaDescriptionLength = form.watch("metaDescription")?.length || 0;

  // Handle image upload
  const handleImageUpload = async (file: File) => {
    setImageUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("type", "blog");

      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        throw new Error("Upload failed");
      }

      const result = await response.json();
      form.setValue("featuredImage", result.url, { shouldDirty: true });

      toast({ title: "Image uploaded" });
    } catch {
      toast({
        title: "Upload failed",
        description: "The image didn't upload. Please try again.",
        variant: "destructive",
      });
    } finally {
      setImageUploading(false);
    }
  };

  // Handle form submission
  const onSubmit = async (data: BlogFormData) => {
    setIsSubmitting(true);
    try {
      const submitData: BlogPostInput = {
        title: data.title,
        slug: data.slug,
        excerpt: data.excerpt,
        content: data.content,
        status: data.status,
        category: data.category,
        author: data.author,
        isFeatured: data.isFeatured,
        featuredImage: data.featuredImage || undefined,
        imageAlt: data.imageAlt || undefined,
        metaTitle: data.metaTitle || undefined,
        metaDescription: data.metaDescription || undefined,
        publishedAt: data.publishedAt ? new Date(data.publishedAt) : undefined,
        scheduledFor: data.scheduledFor ? new Date(data.scheduledFor) : undefined,
      };

      let result;
      if (mode === "create") {
        result = await createBlogPost(submitData);
      } else {
        result = await updateBlogPost({
          id: initialData!.id,
          ...submitData,
        });
      }

      if (result.success) {
        toast({ title: mode === "create" ? "Post created" : "Post saved" });
        router.replace("/admin/settings/blog");
      } else {
        throw new Error(result.error);
      }
    } catch {
      toast({
        title: "That didn't work",
        description: `The post wasn't ${mode === "create" ? "created" : "saved"}. Please try again.`,
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <GlassPanel title="Post" className="gap-5">
          <Field label="Title" htmlFor="blog-title" required error={errors.title?.message}>
            <Input
              id="blog-title"
              aria-describedby="blog-title-message"
              placeholder="Five sandbars worth the trip this summer"
              aria-invalid={!!errors.title}
              {...text("title")}
            />
          </Field>

          <Field
            label="URL slug"
            htmlFor="blog-slug"
            required
            error={errors.slug?.message}
            hint={
              <>
                Lowercase letters, numbers and hyphens. The post lives at /news/
                <span className="text-foreground/85">{slug || "your-slug"}</span>
              </>
            }
          >
            <Input
              id="blog-slug"
              aria-describedby="blog-slug-message"
              placeholder="five-sandbars-worth-the-trip"
              aria-invalid={!!errors.slug}
              {...text("slug")}
            />
          </Field>

          <Field
            label="Excerpt"
            htmlFor="blog-excerpt"
            required
            error={errors.excerpt?.message}
            hint={`Shown in post previews. ${excerptLength}/500 characters.`}
          >
            <Textarea
              id="blog-excerpt"
              aria-describedby="blog-excerpt-message"
              rows={3}
              placeholder="Our captains' favorite spots to anchor, swim and spend the afternoon."
              aria-invalid={!!errors.excerpt}
              {...text("excerpt")}
            />
          </Field>

          <Field label="Content" htmlFor="blog-content" required error={errors.content?.message}>
            <Textarea
              id="blog-content"
              aria-describedby="blog-content-message"
              rows={16}
              className="font-mono"
              aria-invalid={!!errors.content}
              {...text("content")}
            />
          </Field>
        </GlassPanel>

        <div className="flex min-w-0 flex-col gap-4">
          <GlassPanel title="Publishing" className="gap-5">
            <Field label="Status">
              <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
                <SegmentedPills
                  label="Status"
                  size="sm"
                  options={STATUS_OPTIONS}
                  value={watchedStatus}
                  onChange={(status) => form.setValue("status", status, { shouldDirty: true })}
                />
              </div>
            </Field>

            {watchedStatus === "PUBLISHED" && (
              <Field
                label="Publish date"
                htmlFor="blog-published-at"
                optional
                hint="Leave empty to use the current date and time."
                error={errors.publishedAt?.message}
              >
                <Input
                  id="blog-published-at"
                  aria-describedby="blog-published-at-message"
                  type="datetime-local"
                  {...text("publishedAt")}
                />
              </Field>
            )}

            {watchedStatus === "SCHEDULED" && (
              <Field
                label="Publish on"
                htmlFor="blog-scheduled-for"
                hint="When the post goes live on its own."
                error={errors.scheduledFor?.message}
              >
                <Input
                  id="blog-scheduled-for"
                  aria-describedby="blog-scheduled-for-message"
                  type="datetime-local"
                  {...text("scheduledFor")}
                />
              </Field>
            )}

            <Field label="Category" htmlFor="blog-category" error={errors.category?.message}>
              <Controller
                control={form.control}
                name="category"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="blog-category" aria-describedby="blog-category-message">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {categoryOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>

            <Field
              label="Author"
              htmlFor="blog-author"
              required
              hint="The person who wrote the post."
              error={errors.author?.message}
            >
              <Input
                id="blog-author"
                aria-describedby="blog-author-message"
                aria-invalid={!!errors.author}
                {...text("author")}
              />
            </Field>

            <Controller
              control={form.control}
              name="isFeatured"
              render={({ field }) => (
                <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-glass-border pt-4">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">Featured</span>
                    <span className="block text-[13px] text-muted-foreground">
                      Featured posts appear prominently on the news page.
                    </span>
                  </span>
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
          </GlassPanel>

          <GlassPanel title="Image" className="gap-4">
            {featuredImage ? (
              <div className="relative overflow-hidden rounded-xl ring-1 ring-glass-border">
                <Image
                  src={featuredImage}
                  alt="Featured image preview"
                  width={640}
                  height={400}
                  className="aspect-[16/10] w-full object-cover"
                />
                <Button
                  type="button"
                  variant="glass"
                  size="icon"
                  aria-label="Remove image"
                  className="absolute right-2 top-2 size-9 rounded-full border-0 backdrop-blur-xl"
                  onClick={() => form.setValue("featuredImage", "", { shouldDirty: true })}
                >
                  <X className="size-4" />
                </Button>
              </div>
            ) : (
              <div className="flex aspect-[16/10] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-input text-sm text-muted-foreground">
                <ImagePlus className="size-6" />
                No image yet
              </div>
            )}

            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageUpload(file);
              }}
              className="hidden"
              id="image-upload"
            />
            <label htmlFor="image-upload" className="self-start">
              <Button
                type="button"
                variant="glass"
                className="cursor-pointer border-0"
                disabled={imageUploading}
                asChild
              >
                <span>
                  {imageUploading ? <Loader2 className="animate-spin" /> : <Upload />}
                  {imageUploading ? "Uploading…" : featuredImage ? "Replace image" : "Upload image"}
                </span>
              </Button>
            </label>

            {featuredImage ? (
              <Field
                label="Alt text"
                htmlFor="blog-image-alt"
                optional
                hint="Describes the image for people using screen readers."
              >
                <Input
                  id="blog-image-alt"
                  aria-describedby="blog-image-alt-message"
                  placeholder="A center console anchored off a sandbar at sunset"
                  {...text("imageAlt")}
                />
              </Field>
            ) : null}
          </GlassPanel>

          <GlassPanel title="Search engines" className="gap-5">
            <Field
              label="Meta title"
              htmlFor="blog-meta-title"
              optional
              error={errors.metaTitle?.message}
              hint={`Best at 50 to 60 characters. ${metaTitleLength}/60.`}
            >
              <Input
                id="blog-meta-title"
                aria-describedby="blog-meta-title-message"
                aria-invalid={!!errors.metaTitle}
                {...text("metaTitle")}
              />
            </Field>
            <Field
              label="Meta description"
              htmlFor="blog-meta-description"
              optional
              error={errors.metaDescription?.message}
              hint={`Best at 150 to 160 characters. ${metaDescriptionLength}/160.`}
            >
              <Textarea
                id="blog-meta-description"
                aria-describedby="blog-meta-description-message"
                rows={3}
                aria-invalid={!!errors.metaDescription}
                {...text("metaDescription")}
              />
            </Field>
          </GlassPanel>
        </div>
      </div>

      {/* Cancel and Save stay in reach on a long post. */}
      <div className="glass-panel sticky bottom-4 z-20 flex items-center gap-2 self-end rounded-full p-1.5">
        <Button
          type="button"
          variant="glass"
          size="pill"
          onClick={() => router.replace("/admin/settings/blog")}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button type="submit" size="pill" disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="animate-spin" /> : null}
          {isSubmitting
            ? mode === "create"
              ? "Creating…"
              : "Saving…"
            : mode === "create"
              ? "Create post"
              : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
