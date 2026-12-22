"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, ImagePlus, MoreHorizontal, Send, Trash2, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { DateTimePicker } from "@/shared/components/ui/date-time-picker";
import { Textarea } from "@/shared/components/ui/textarea";
import { Field, FieldGroup } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { SegmentedPills } from "@/shared/admin/filters";
import { cn } from "@/shared/lib/utils/general-utils";
import { renderCampaignEmail } from "@/features/marketing/lib/campaign-email";
import { campaignProblem } from "@/features/marketing/domain/campaign-rules";
import type {
  Campaign,
  CampaignAudience,
  CampaignFields,
} from "@/features/marketing/marketing.types";
import {
  cancelScheduledCampaign,
  deleteCampaignDraft,
  saveCampaignDraft,
  sendCampaign,
  sendCampaignTest,
} from "@/features/marketing/marketing.actions";
import { CampaignStatusBadge, campaignTime, effectiveStatus } from "./campaign-status";
import { GlassColumns, GlassHeader, GlassPanel } from "@/shared/admin/components/glass";

type Fields = CampaignFields;

function fieldsOf(c: Campaign): Fields {
  return {
    name: c.name,
    subject: c.subject,
    previewText: c.previewText,
    heading: c.heading,
    body: c.body,
    imageUrl: c.imageUrl,
    buttonLabel: c.buttonLabel,
    buttonUrl: c.buttonUrl,
    audience: c.audience,
  };
}

/**
 * Write a campaign, see it as recipients will, test it, send or schedule it.
 * Drafts save themselves a moment after each change. Once sent or scheduled
 * it's read-only, with the results a click away in Resend. The form on the
 * left, the preview beside it in view (GlassColumns' sticky side). A
 * scheduled time is on the team's clock (Eastern), as the picker says.
 */
export function CampaignEditor({
  campaign,
  audiences,
  pending,
  pendingUnsubscribes,
  mailingAddress,
  from,
  myEmail,
  myFirstName,
}: {
  campaign: Campaign;
  audiences: CampaignAudience[];
  pending: number;
  pendingUnsubscribes: number;
  mailingAddress: string | null;
  from: string;
  myEmail: string;
  myFirstName: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const editable = campaign.status === "DRAFT";
  const [fields, setFields] = useState<Fields>(() => fieldsOf(campaign));
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [uploading, setUploading] = useState(false);
  const [testTo, setTestTo] = useState(myEmail);
  const [testing, setTesting] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [scheduleAt, setScheduleAt] = useState("");
  const [sending, setSending] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    if (!dirty.current) return true;
    dirty.current = false;
    setSaveState("saving");
    const result = await saveCampaignDraft(campaign.id, {
      ...fields,
      imageUrl: fields.imageUrl ?? "",
      buttonLabel: fields.buttonLabel ?? "",
      buttonUrl: fields.buttonUrl ?? "",
    });
    setSaveState(result.success ? "saved" : "error");
    if (!result.success)
      toast({ title: "Draft not saved", description: result.error, variant: "destructive" });
    return result.success;
  }, [campaign.id, fields, toast]);

  // Save a moment after the last change.
  useEffect(() => {
    if (!dirty.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 900);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [fields, save]);

  function set<K extends keyof Fields>(key: K, value: Fields[K]) {
    dirty.current = true;
    setFields((f) => ({ ...f, [key]: value }));
  }

  const preview = useMemo(
    () =>
      renderCampaignEmail(
        {
          previewText: fields.previewText,
          heading: fields.heading,
          body: fields.body,
          imageUrl: fields.imageUrl,
          buttonLabel: fields.buttonLabel,
          buttonUrl: fields.buttonUrl,
        },
        { kind: "sample", mailingAddress: mailingAddress ?? "", firstName: myFirstName }
      ).html,
    [fields, mailingAddress, myFirstName]
  );

  const audience = audiences.find((a) => a.value === fields.audience) ?? audiences[0];
  const recipients = editable ? (audience?.size ?? 0) : (campaign.recipientCount ?? 0);
  const blockers = [
    mailingAddress
      ? campaignProblem(fields, mailingAddress)
      : "Add the company's mailing address on the Campaigns page.",
    pendingUnsubscribes > 0 &&
      `${pendingUnsubscribes.toLocaleString()} ${pendingUnsubscribes === 1 ? "unsubscribe is" : "unsubscribes are"} waiting to sync. Sync ${pendingUnsubscribes === 1 ? "it" : "them"} on the Mailing list first.`,
    recipients === 0 && "Nobody on that list is subscribed.",
  ].filter(Boolean) as string[];

  async function uploadImage(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("type", "marketing");
      const res = await fetch("/api/upload", { method: "POST", body: form });
      if (!res.ok) throw new Error();
      const { url } = (await res.json()) as { url: string };
      set("imageUrl", url);
    } catch {
      toast({ title: "Upload failed", description: "Try another image.", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }

  async function runTest() {
    setTesting(true);
    if (!(await save())) return setTesting(false);
    const result = await sendCampaignTest(campaign.id, testTo);
    setTesting(false);
    toast(
      result.success
        ? { title: result.message ?? "Test sent" }
        : { title: "Test not sent", description: result.error, variant: "destructive" }
    );
  }

  async function runDelete() {
    setDeleting(true);
    const result = await deleteCampaignDraft(campaign.id);
    if (result.success) {
      router.replace("/admin/marketing/campaigns");
      return;
    }
    setDeleting(false);
    setDeleteOpen(false);
    toast({ title: "That didn't work", description: result.error, variant: "destructive" });
  }

  async function runSend() {
    setSending(true);
    if (!(await save())) return setSending(false);
    // The picker's value is already an instant (ISO).
    const at = when === "later" && scheduleAt ? scheduleAt : null;
    const result = await sendCampaign(campaign.id, at);
    setSending(false);
    if (result.success) {
      setSendOpen(false);
      toast({ title: result.message ?? "Sent" });
      router.refresh();
    } else {
      toast({ title: "Not sent", description: result.error, variant: "destructive" });
    }
  }

  const status = effectiveStatus(campaign);
  const audienceLabel = (value: string) => audiences.find((a) => a.value === value)?.label ?? value;
  const title = (editable ? fields.name : campaign.name) || "Untitled campaign";

  return (
    <div>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title={title}
        meta={
          <>
            <CampaignStatusBadge campaign={campaign} />
            {editable && (
              <span>
                {saveState === "saving" ? "Saving…" : saveState === "error" ? "Not saved" : "Saved"}
              </span>
            )}
          </>
        }
        actions={
          editable ? (
            <>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="glass" size="pill">
                    Send test
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="flex w-80 flex-col gap-3">
                  <Field label="Send a test copy to" htmlFor="test-to">
                    <Input
                      id="test-to"
                      type="email"
                      value={testTo}
                      onChange={(e) => setTestTo(e.target.value)}
                    />
                  </Field>
                  <Button
                    size="pill"
                    className="w-full"
                    disabled={testing || !testTo.trim()}
                    onClick={() => void runTest()}
                  >
                    {testing ? "Sending…" : "Send test"}
                  </Button>
                </PopoverContent>
              </Popover>
              <Button size="pill" onClick={() => setSendOpen(true)}>
                <Send />
                Send
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="glass" size="icon-round" aria-label="Campaign actions">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => setDeleteOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Delete draft
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : campaign.resendBroadcastId ? (
            <Button asChild variant="glass" size="pill">
              <a
                href={`https://resend.com/broadcasts/${campaign.resendBroadcastId}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink />
                Results in Resend
              </a>
            </Button>
          ) : null
        }
      />

      {/* GlassHeader brings its own space below. */}
      <div className="flex flex-col gap-5">
        {!editable && (
          <GlassPanel className="sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <p className="text-sm text-foreground">
              {status === "SCHEDULED" && campaign.scheduledAt
                ? `Scheduled for ${campaignTime(campaign.scheduledAt)}`
                : `Sent ${campaignTime(campaign.sentAt ?? campaign.scheduledAt ?? campaign.updatedAt)}`}
              {` to ${recipients.toLocaleString()} ${recipients === 1 ? "person" : "people"} · ${audienceLabel(campaign.audience)}`}
            </p>
            {status === "SCHEDULED" && (
              <Button
                variant="glass"
                size="pill"
                className="self-start sm:self-auto"
                onClick={async () => {
                  const result = await cancelScheduledCampaign(campaign.id);
                  toast(
                    result.success
                      ? { title: result.message ?? "Cancelled" }
                      : {
                          title: "That didn't work",
                          description: result.error,
                          variant: "destructive",
                        }
                  );
                  router.refresh();
                }}
              >
                Cancel schedule
              </Button>
            )}
          </GlassPanel>
        )}

        <GlassColumns
          split="7/5"
          sticky
          sideLabel="Preview"
          side={
            <GlassPanel flush>
              <div className="flex items-center justify-between gap-3 border-b border-glass-border px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-xs text-muted-foreground">{from}</p>
                  <p className="truncate text-sm font-semibold text-foreground">
                    {fields.subject || "No subject yet"}
                  </p>
                </div>
                <SegmentedPills
                  label="Preview size"
                  size="sm"
                  value={device}
                  onChange={setDevice}
                  options={[
                    { value: "desktop", label: "Desktop" },
                    { value: "mobile", label: "Mobile" },
                  ]}
                />
              </div>
              {/* The email's own canvas color, so the preview matches the inbox. Until there's
                  a heading, a message or a picture, one quiet line, not a tall blank page. */}
              {fields.heading.trim() || fields.body.trim() || fields.imageUrl ? (
                <div className="flex min-h-[620px] flex-1 justify-center overflow-hidden bg-[#f4f1ea]">
                  <iframe
                    title="Email preview"
                    srcDoc={preview}
                    sandbox=""
                    className={cn(
                      "h-full min-h-[620px] border-0 bg-white transition-[width]",
                      device === "mobile" ? "w-full max-w-[390px]" : "w-full"
                    )}
                  />
                </div>
              ) : (
                <div className="bg-[#f4f1ea] px-5 py-10 text-center">
                  <p className="text-sm text-[#5b6678]">Your email shows here as you write it.</p>
                </div>
              )}
            </GlassPanel>
          }
        >
          {/* Form. min-w-0: a fieldset is as wide as its content otherwise. */}
          <GlassPanel>
            <fieldset
              disabled={!editable}
              className="flex min-w-0 flex-col gap-5 disabled:opacity-90"
            >
              <FieldGroup>
                <Field
                  label="Campaign name"
                  htmlFor="campaign-name"
                  hint="For the team. Recipients don't see it."
                >
                  <Input
                    id="campaign-name"
                    value={fields.name}
                    onChange={(e) => set("name", e.target.value)}
                    placeholder="June open dates"
                  />
                </Field>
              </FieldGroup>

              <FieldGroup title="Inbox">
                <Field label="Subject" htmlFor="subject">
                  <Input
                    id="subject"
                    value={fields.subject}
                    onChange={(e) => set("subject", e.target.value)}
                    placeholder="Summer on the water starts now"
                  />
                </Field>
                <Field
                  label="Preview text"
                  htmlFor="preview"
                  hint="Shown after the subject in the inbox."
                >
                  <Input
                    id="preview"
                    value={fields.previewText}
                    onChange={(e) => set("previewText", e.target.value)}
                    placeholder="Long days, calm water and open dates in June"
                  />
                </Field>
                <Field label="Send to" htmlFor="audience">
                  <Select value={fields.audience} onValueChange={(v) => set("audience", v)}>
                    <SelectTrigger id="audience">
                      {/* The label as children: Radix fills SelectValue only after hydration. */}
                      <SelectValue>
                        {audience ? `${audience.label} · ${audience.size.toLocaleString()}` : null}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {audiences.map((a) => (
                        <SelectItem key={a.value} value={a.value}>
                          {a.label} · {a.size.toLocaleString()}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </FieldGroup>

              <FieldGroup title="Email">
                <Field label="Image" optional>
                  {fields.imageUrl ? (
                    <div className="relative overflow-hidden rounded-xl ring-1 ring-glass-border">
                      {/* eslint-disable-next-line @next/next/no-img-element -- any uploaded URL, previewed as the email shows it */}
                      <img src={fields.imageUrl} alt="" className="max-h-56 w-full object-cover" />
                      {editable && (
                        <Button
                          type="button"
                          variant="glass"
                          size="icon-round"
                          aria-label="Remove image"
                          onClick={() => set("imageUrl", null)}
                          className="absolute right-2 top-2 backdrop-blur-xl"
                        >
                          <X className="size-4" />
                        </Button>
                      )}
                    </div>
                  ) : (
                    <label
                      className={cn(
                        "flex items-center justify-center gap-2 rounded-xl border border-dashed border-input px-4 py-6 text-sm text-muted-foreground",
                        editable && "cursor-pointer hover:border-primary/60 hover:text-foreground"
                      )}
                    >
                      <ImagePlus className="size-4" />
                      {uploading ? "Uploading…" : "Add an image"}
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={!editable || uploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void uploadImage(file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </Field>
                <Field label="Heading" htmlFor="heading">
                  <Input
                    id="heading"
                    value={fields.heading}
                    onChange={(e) => set("heading", e.target.value)}
                    placeholder="Your summer charter is waiting"
                  />
                </Field>
                <Field
                  label="Message"
                  htmlFor="body"
                  hint={
                    <>
                      Blank line for a new paragraph · **bold** · [link text](https://…) ·{" "}
                      {"{{first_name}}"} for their name
                    </>
                  }
                >
                  <Textarea
                    id="body"
                    rows={11}
                    value={fields.body}
                    onChange={(e) => set("body", e.target.value)}
                    placeholder={"Hi {{first_name}},\n\nWrite your message here."}
                    className="resize-y"
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  <Field label="Button" htmlFor="button-label" optional>
                    <Input
                      id="button-label"
                      value={fields.buttonLabel ?? ""}
                      onChange={(e) => set("buttonLabel", e.target.value)}
                      placeholder="Book your trip"
                    />
                  </Field>
                  <Field label="Button link" htmlFor="button-url" optional>
                    <Input
                      id="button-url"
                      value={fields.buttonUrl ?? ""}
                      onChange={(e) => set("buttonUrl", e.target.value)}
                      placeholder="https://www.kosyachts.com/boats/search"
                    />
                  </Field>
                </div>
              </FieldGroup>
            </fieldset>
          </GlassPanel>
        </GlassColumns>
      </div>

      <Dialog open={sendOpen} onOpenChange={(o) => !sending && setSendOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send “{fields.subject || fields.name}”</DialogTitle>
            <DialogDescription>
              To {audience?.label ?? "Everyone"} · {recipients.toLocaleString()}{" "}
              {recipients === 1 ? "person" : "people"}. People who unsubscribed are skipped.
            </DialogDescription>
          </DialogHeader>

          {blockers.length > 0 ? (
            <ul className="space-y-1.5 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning ring-1 ring-inset ring-warning/40">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
              <li className="pt-1">
                <Link
                  href={
                    pendingUnsubscribes > 0
                      ? "/admin/marketing/mailing-list"
                      : "/admin/marketing/campaigns"
                  }
                  className="font-medium underline"
                >
                  Go there
                </Link>
              </li>
            </ul>
          ) : (
            <div className="flex flex-col gap-4">
              {pending > pendingUnsubscribes && (
                <p className="text-sm text-muted-foreground">
                  {(pending - pendingUnsubscribes).toLocaleString()} new or changed contacts
                  haven&apos;t reached Resend yet. New ones won&apos;t get this unless you sync them
                  on the Mailing list first.
                </p>
              )}
              <SegmentedPills
                label="When"
                value={when}
                onChange={setWhen}
                className="self-start"
                options={[
                  { value: "now", label: "Send now" },
                  { value: "later", label: "Schedule" },
                ]}
              />
              {when === "later" && (
                <Field label="Send at" htmlFor="send-at">
                  {/* No timeZone: the team's clock (Eastern), named in the field. */}
                  <DateTimePicker id="send-at" value={scheduleAt} onChange={setScheduleAt} />
                </Field>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              onClick={() => setSendOpen(false)}
              disabled={sending}
            >
              Cancel
            </Button>
            <Button
              size="pill"
              disabled={sending || blockers.length > 0 || (when === "later" && !scheduleAt)}
              onClick={() => void runSend()}
            >
              {sending
                ? "Sending…"
                : when === "later"
                  ? "Schedule"
                  : `Send to ${recipients.toLocaleString()} ${recipients === 1 ? "person" : "people"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={(o) => !deleting && setDeleteOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete “{title}”?</DialogTitle>
            <DialogDescription>
              The draft is removed for good. Nothing has been sent.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="pill"
              onClick={() => void runDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete draft"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
