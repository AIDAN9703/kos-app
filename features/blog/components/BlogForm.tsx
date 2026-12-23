"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ImagePlus, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { DateTimePicker } from "@/shared/components/ui/date-time-picker";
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
import { GlassColumns, GlassHeader, GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { BLOG_CATEGORY_LABELS } from "@/features/blog/blog.constants";
import { createBlogPost, updateBlogPost } from "@/features/blog/blog.actions";
import type { BlogPostInput } from "@/features/blog/blog.validation";
import type { BlogDetails, BlogStatus } from "@/features/blog/blog.types";
import { BlogPostActions } from "@/features/blog/components/admin/BlogPostActions";
import {
  BLOG_PATH,
  postHeadline,
  saveStateWords,
} from "@/features/blog/components/admin/blog-words";
import { useToast } from "@/shared/lib/hooks/use-toast";

// Validation schema
const blogFormSchema = z.object({
  title: z.string().min(1, "Enter a title.").max(200, "Use 200 characters or fewer for the title."),
  slug: z
    .string()
    .min(1, "Enter a URL slug.")
    .max(100, "Use 100 characters or fewer for the URL slug.")
    .regex(/^[a-z0-9-]+$/, "Use only lowercase letters, numbers and hyphens."),
  excerpt: z
    .string()
    .min(1, "Enter an excerpt.")
    .max(500, "Use 500 characters or fewer for the excerpt."),
  content: z.string().min(1, "Enter the post's content."),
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
    .min(1, "Enter an author.")
    .max(100, "Use 100 characters or fewer for the author."),
  isFeatured: z.boolean(),
  featuredImage: z.string().optional(),
  imageAlt: z.string().optional(),
  metaTitle: z.string().max(60, "Use 60 characters or fewer for the meta title.").optional(),
  metaDescription: z
    .string()
    .max(160, "Use 160 characters or fewer for the meta description.")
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
  | "metaDescription";

interface BlogFormProps {
  mode: "create" | "edit";
  initialData?: BlogDetails;
  /** The title row's words: the post's name, and its chip and numbers under it. */
  header: { title: ReactNode; meta?: ReactNode };
}

const categoryOptions = Object.entries(BLOG_CATEGORY_LABELS).map(([value, label]) => ({
  value,
  label,
}));

/**
 * A stored instant as the date pickers hold it, an ISO string. They show
 * and pick it on the team's clock (Eastern, named in the field); saving
 * reads it back with `new Date(value)`.
 */
function toIso(instant: Date | string | null | undefined): string {
  return instant ? new Date(instant).toISOString() : "";
}

const STATUS_OPTIONS: { value: BlogStatus; label: string }[] = [
  { value: "DRAFT", label: "Draft" },
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "PUBLISHED", label: "Published" },
  { value: "ARCHIVED", label: "Archived" },
];

/**
 * Writing or editing a news post: the words on the left; publishing, the
 * image and the search-engine text on the right; and a bar that stays at the
 * bottom with what's missing or unsaved, Cancel and Save. Cancel and the back
 * arrow leave without saving.
 */
export default function BlogForm({ mode, initialData, header }: BlogFormProps) {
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
      publishedAt: toIso(initialData?.publishedAt),
      scheduledFor: toIso(initialData?.scheduledFor),
    },
  });

  const { errors, defaultValues, isDirty } = form.formState;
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
        title: "Image not uploaded",
        description: "Try again, or choose a different image.",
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
        router.replace(BLOG_PATH);
      } else {
        throw new Error(result.error);
      }
    } catch {
      toast({
        title: mode === "create" ? "Post not created" : "Post not saved",
        description: "Something went wrong. Try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <GlassHeader
        back={BLOG_PATH}
        title={header.title}
        meta={header.meta}
        actions={
          initialData ? (
            <BlogPostActions
              id={initialData.id}
              title={postHeadline(initialData.title)}
              slug={initialData.slug}
              published={initialData.status === "PUBLISHED"}
            />
          ) : undefined
        }
      />
      {/* The margin keeps a field that needs fixing, or is tabbed to, clear of the bar at the bottom. */}
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="[&_:is(input,textarea,button)]:scroll-mb-48"
      >
        <GlassColumns
          side={
            <>
              <GlassPanel title="Publishing">
                <Field label="Status">
                  <SegmentedPills
                    label="Status"
                    size="sm"
                    options={STATUS_OPTIONS}
                    value={watchedStatus}
                    onChange={(status) => form.setValue("status", status, { shouldDirty: true })}
                  />
                </Field>

                {watchedStatus === "PUBLISHED" && (
                  <Field
                    label="Publish date"
                    htmlFor="blog-published-at"
                    error={errors.publishedAt?.message}
                  >
                    <Controller
                      control={form.control}
                      name="publishedAt"
                      render={({ field }) => (
                        <div className="flex flex-wrap items-center gap-2">
                          <DateTimePicker
                            id="blog-published-at"
                            value={field.value}
                            onChange={field.onChange}
                            placeholder="Now"
                            className="min-w-56 flex-1"
                          />
                          {/* The picker can't be emptied, so going back to "now" is its
                              own button. A post already published keeps its date. */}
                          {field.value && !initialData?.publishedAt ? (
                            <Button
                              type="button"
                              variant="glass"
                              size="pill-sm"
                              onClick={() => field.onChange("")}
                            >
                              Use now
                            </Button>
                          ) : null}
                        </div>
                      )}
                    />
                  </Field>
                )}

                {watchedStatus === "SCHEDULED" && (
                  <Field
                    label="Publish date"
                    htmlFor="blog-scheduled-for"
                    hint="Publishes automatically at this time."
                    error={errors.scheduledFor?.message}
                  >
                    <Controller
                      control={form.control}
                      name="scheduledFor"
                      render={({ field }) => (
                        <DateTimePicker
                          id="blog-scheduled-for"
                          value={field.value}
                          onChange={field.onChange}
                        />
                      )}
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
                          {/* The label as children: Radix fills SelectValue only after hydration. */}
                          <SelectValue>{BLOG_CATEGORY_LABELS[field.value]}</SelectValue>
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

                <Field label="Author" htmlFor="blog-author" required error={errors.author?.message}>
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
                          Shown at the top of the news page. Feature one post at a time.
                        </span>
                      </span>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </label>
                  )}
                />
              </GlassPanel>

              <GlassPanel title="Image">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImageUpload(file);
                    e.target.value = "";
                  }}
                  className="hidden"
                  id="image-upload"
                  disabled={imageUploading}
                />
                {featuredImage ? (
                  <>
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
                        size="icon-round"
                        aria-label="Remove image"
                        // Solid enough to see on any photo.
                        className="absolute top-2 right-2 bg-background/80 hover:bg-background"
                        onClick={() => form.setValue("featuredImage", "", { shouldDirty: true })}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                    <label htmlFor="image-upload" className="self-start">
                      <Button
                        type="button"
                        variant="glass"
                        size="pill"
                        className="cursor-pointer"
                        disabled={imageUploading}
                        asChild
                      >
                        <span>
                          {imageUploading ? <Loader2 className="animate-spin" /> : <Upload />}
                          {imageUploading ? "Uploading…" : "Replace image"}
                        </span>
                      </Button>
                    </label>
                    <Field
                      label="Alt text"
                      htmlFor="blog-image-alt"
                      hint="Read aloud by screen readers. Defaults to the post title."
                    >
                      <Input
                        id="blog-image-alt"
                        aria-describedby="blog-image-alt-message"
                        placeholder="A center console anchored off a sandbar at sunset"
                        {...text("imageAlt")}
                      />
                    </Field>
                  </>
                ) : (
                  // The same drop-in as a campaign's image: the box is the button.
                  <label
                    htmlFor="image-upload"
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-input px-4 py-6 text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
                  >
                    {imageUploading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <ImagePlus className="size-4" />
                    )}
                    {imageUploading ? "Uploading…" : "Upload image"}
                  </label>
                )}
              </GlassPanel>

              <GlassPanel title="Search engine listing">
                <Field
                  label="Meta title"
                  htmlFor="blog-meta-title"
                  error={errors.metaTitle?.message}
                  hint={`${metaTitleLength}/60 characters. 50 to 60 recommended.`}
                >
                  <Input
                    id="blog-meta-title"
                    aria-describedby="blog-meta-title-message"
                    placeholder="Defaults to the post title"
                    aria-invalid={!!errors.metaTitle}
                    {...text("metaTitle")}
                  />
                </Field>
                <Field
                  label="Meta description"
                  htmlFor="blog-meta-description"
                  error={errors.metaDescription?.message}
                  hint={`${metaDescriptionLength}/160 characters. 150 to 160 recommended.`}
                >
                  <Textarea
                    id="blog-meta-description"
                    aria-describedby="blog-meta-description-message"
                    placeholder="Defaults to the excerpt"
                    rows={3}
                    aria-invalid={!!errors.metaDescription}
                    {...text("metaDescription")}
                  />
                </Field>
              </GlassPanel>
            </>
          }
        >
          <GlassPanel title="Post">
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
                  Lowercase letters, numbers and hyphens. Page address: /news/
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

            <Field
              label="Content"
              htmlFor="blog-content"
              required
              error={errors.content?.message}
              hint="Plain text. Line breaks are kept."
            >
              <Textarea
                id="blog-content"
                aria-describedby="blog-content-message"
                rows={16}
                aria-invalid={!!errors.content}
                {...text("content")}
              />
            </Field>
          </GlassPanel>
        </GlassColumns>

        {/* Opaque: the post's photo scrolls past behind it. */}
        <div className="glass-panel sticky bottom-0 z-30 mt-5 flex flex-col gap-3 bg-glass-surface p-3 sm:flex-row sm:items-center sm:justify-between sm:pl-5">
          <p
            aria-live="polite"
            className="min-w-0 text-sm text-muted-foreground max-sm:px-2 max-sm:pt-1"
          >
            {saveStateWords(form.watch(), { isNew: mode === "create", changed: isDirty })}
          </p>
          <div className="flex shrink-0 gap-2 max-sm:*:flex-1">
            <Button asChild variant="glass" size="pill">
              <Link href={BLOG_PATH}>Cancel</Link>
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
        </div>
      </form>
    </>
  );
}
