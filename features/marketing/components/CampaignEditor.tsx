"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, ImagePlus, MoreHorizontal, Send, Trash2, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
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
import {
  UNTITLED_CAMPAIGN,
  campaignLabel,
  type CampaignSender,
} from "@/features/marketing/domain/campaign-words";
import type {
  Campaign,
  CampaignAudience,
  CampaignFields,
} from "@/features/marketing/marketing.types";
import {
  deleteCampaignDraft,
  sendCampaign,
  sendCampaignTest,
} from "@/features/marketing/marketing.actions";
import { GlassColumns, GlassHeader, GlassPanel } from "@/shared/admin/components/glass";
import {
  COPY_WITHOUT_LAST_CHANGES,
  sentMeanwhile,
  unsavedWords,
  type AutosaveState,
} from "./autosave";
import { CampaignOutcomePanel } from "./CampaignOutcomePanel";
import { CampaignSendDialog, focusField } from "./CampaignSendDialog";
import { CampaignStatusBadge } from "./campaign-status";
import { DuplicateCampaignButton, type BeforeCopy } from "./DuplicateCampaignButton";
import { refusedInput, sendBlockers } from "./send-blockers";
import { useCampaignAutosave } from "./use-campaign-autosave";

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

/** The draft's save state, in the header: "Saved", "Saving…", or why it isn't. */
function SaveLine({ state }: { state: AutosaveState }) {
  const failed = state.phase === "retrying" || state.phase === "refused";
  return (
    <span role="status" className={cn(failed && "font-medium text-warning")}>
      {state.phase === "saved"
        ? "Saved"
        : state.phase === "saving"
          ? "Saving…"
          : state.phase === "retrying"
            ? "Couldn't save, retrying"
            : `Not saved: ${state.error}`}
    </span>
  );
}

/**
 * Write a campaign, see it as recipients will, test it, send or schedule it.
 * A draft saves itself a moment after each change, when the tab is hidden
 * and when the page closes, and tries again until the server has it
 * (use-campaign-autosave). Once sent or scheduled it's read-only, with who
 * sent it and the results a click away. Every campaign can be duplicated
 * into a new draft. The form on the left, the preview beside it in view
 * (GlassColumns' sticky side). A scheduled time is on the team's clock
 * (Eastern), as the picker says. Off the live site only test addresses
 * (…@resend.dev) get campaigns: the lists count only those, and Send to says
 * so.
 */
export function CampaignEditor({
  campaign,
  audiences,
  pending,
  pendingUnsubscribes,
  mailingAddress,
  canEditAddress,
  from,
  sentBy,
  testAddressesOnly,
  myEmail,
  myFirstName,
}: {
  campaign: Campaign;
  audiences: CampaignAudience[];
  pending: number;
  pendingUnsubscribes: number;
  mailingAddress: string | null;
  /** May this person add the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  from: string;
  /** Who sent or scheduled it (the history log); null for a draft. */
  sentBy: CampaignSender | null;
  /** Off the live site: only test addresses (…@resend.dev) get campaigns, and only they count. */
  testAddressesOnly: boolean;
  myEmail: string;
  myFirstName: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const editable = campaign.status === "DRAFT";
  const {
    fields,
    set,
    state: save,
    flush,
    discard,
    current: currentSave,
  } = useCampaignAutosave(campaign.id, () => fieldsOf(campaign));
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [uploading, setUploading] = useState(false);
  const [testTo, setTestTo] = useState(myEmail);
  const [testing, setTesting] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // An address typed into the Send dialog, until the refreshed page brings it.
  const [addedAddress, setAddedAddress] = useState<string | null>(null);
  const address = mailingAddress ?? addedAddress;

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
        { kind: "sample", mailingAddress: address ?? "", firstName: myFirstName }
      ).html,
    [fields, address, myFirstName]
  );

  const audience = audiences.find((a) => a.value === fields.audience) ?? audiences[0];
  const recipients = editable ? (audience?.size ?? 0) : (campaign.recipientCount ?? 0);
  const refused =
    save.phase === "refused" && save.error
      ? { error: save.error, fieldErrors: save.fieldErrors }
      : null;
  const blockers = sendBlockers({
    fields,
    mailingAddress: address,
    canEditAddress,
    pendingUnsubscribes,
    recipients,
    refused,
    testAddressesOnly,
  });
  /** What the server said about this field when it refused the last save. */
  const fieldError = (key: keyof Fields) =>
    save.phase === "refused" ? (save.fieldErrors?.[key]?.[0] ?? null) : null;

  /**
   * Saves the latest words before a test, a send or a copy. When that doesn't
   * land, a toast titled `title` says why (unsavedWords): a refused field's
   * reason, with the cursor taken to it (`focus`; not from inside the Send
   * dialog, which lists it with Fix it); a refusal nothing in the form can
   * fix, with "Reload the page."; else try again in a moment.
   */
  async function savedFirst(title: string, focus: boolean): Promise<boolean> {
    if (await flush()) return true;
    unsaved(title, focus);
    return false;
  }

  function unsaved(title: string, focus: boolean) {
    const now = currentSave();
    toast({ title, description: unsavedWords(now), variant: "destructive" });
    if (focus && now.phase === "refused") {
      const field = refusedInput({ error: now.error ?? "", fieldErrors: now.fieldErrors });
      if (field) focusField(field);
    }
  }

  /**
   * Duplicate's save first. A campaign sent or scheduled meanwhile can still
   * be copied: as it was saved, which the copy's toast says. Once copied,
   * nothing more is tried here, so leaving brings no "wasn't saved" toast
   * over the copy's.
   */
  const beforeCopy: BeforeCopy = async () => {
    if (await flush()) return { go: true };
    if (sentMeanwhile(currentSave())) {
      return { go: true, note: COPY_WITHOUT_LAST_CHANGES, afterCopy: discard };
    }
    unsaved("Not copied", true);
    return { go: false };
  };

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
    if (!(await savedFirst("Test not sent", true))) {
      setTesting(false);
      return;
    }
    const result = await sendCampaignTest(campaign.id, testTo).catch(() => null);
    setTesting(false);
    toast(
      result?.success
        ? { title: result.message ?? "Test sent" }
        : {
            title: "Test not sent",
            description: result?.error ?? "Couldn't reach the server. Try again.",
            variant: "destructive",
          }
    );
  }

  async function runDelete() {
    setDeleting(true);
    const result = await deleteCampaignDraft(campaign.id).catch(() => null);
    if (result?.success) {
      // Gone: nothing left to save on the way out.
      discard();
      router.replace("/admin/marketing/campaigns");
      return;
    }
    setDeleting(false);
    setDeleteOpen(false);
    toast({
      title: "That didn't work",
      description: result?.error ?? "Couldn't reach the server. Try again.",
      variant: "destructive",
    });
  }

  /** The Send dialog's Send or Schedule: the latest words saved first. True when it went. */
  async function runSend(scheduledAt: string | null): Promise<boolean> {
    if (!(await savedFirst("Not sent", false))) return false;
    const result = await sendCampaign(campaign.id, scheduledAt).catch(() => null);
    if (result?.success) {
      toast({ title: result.message ?? "Sent" });
      router.refresh();
      return true;
    }
    toast({
      title: "Not sent",
      description: result?.error ?? "Couldn't reach the server. Try again.",
      variant: "destructive",
    });
    return false;
  }

  const audienceLabel = (value: string) => audiences.find((a) => a.value === value)?.label ?? value;
  const name = (editable ? fields.name : campaign.name).trim();
  const label = campaignLabel(editable ? fields : campaign);

  return (
    <div>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title={
          // No name yet: the placeholder, muted, so it doesn't read as one.
          <span className={cn(!name && "text-muted-foreground")}>{name || UNTITLED_CAMPAIGN}</span>
        }
        meta={
          <>
            <CampaignStatusBadge status={campaign.status} />
            {editable && <SaveLine state={save} />}
          </>
        }
        actions={
          <>
            <DuplicateCampaignButton
              campaignId={campaign.id}
              beforeCopy={editable ? beforeCopy : undefined}
            />
            {editable ? (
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
                  title="Opens and clicks, in Resend (the email service)"
                >
                  <ExternalLink />
                  See results
                </a>
              </Button>
            ) : null}
          </>
        }
      />

      {/* GlassHeader brings its own space below. */}
      <div className="flex flex-col gap-5">
        {!editable && (
          <CampaignOutcomePanel
            campaign={campaign}
            recipients={recipients}
            listName={audienceLabel(campaign.audience)}
            sentBy={sentBy}
          />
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
                  error={fieldError("name")}
                >
                  <Input
                    id="campaign-name"
                    value={fields.name}
                    aria-invalid={!!fieldError("name")}
                    aria-describedby="campaign-name-message"
                    onChange={(e) => set("name", e.target.value)}
                    placeholder="June open dates"
                  />
                </Field>
              </FieldGroup>

              <FieldGroup title="Inbox">
                <Field label="Subject" htmlFor="subject" error={fieldError("subject")}>
                  <Input
                    id="subject"
                    value={fields.subject}
                    aria-invalid={!!fieldError("subject")}
                    aria-describedby={fieldError("subject") ? "subject-message" : undefined}
                    onChange={(e) => set("subject", e.target.value)}
                    placeholder="Summer on the water starts now"
                  />
                </Field>
                <Field
                  label="Preview text"
                  htmlFor="preview"
                  hint="Shown after the subject in the inbox."
                  error={fieldError("previewText")}
                >
                  <Input
                    id="preview"
                    value={fields.previewText}
                    aria-invalid={!!fieldError("previewText")}
                    aria-describedby="preview-message"
                    onChange={(e) => set("previewText", e.target.value)}
                    placeholder="Long days, calm water and open dates in June"
                  />
                </Field>
                <Field
                  label="Send to"
                  htmlFor="audience"
                  hint={
                    editable && testAddressesOnly
                      ? "Off the live site only test addresses (…@resend.dev) get campaigns, so only they're counted."
                      : undefined
                  }
                  error={fieldError("audience")}
                >
                  <Select value={fields.audience} onValueChange={(v) => set("audience", v)}>
                    <SelectTrigger
                      id="audience"
                      aria-invalid={!!fieldError("audience")}
                      aria-describedby={
                        fieldError("audience") || (editable && testAddressesOnly)
                          ? "audience-message"
                          : undefined
                      }
                    >
                      {/* The label as children: Radix fills SelectValue only after hydration.
                          Once sent, the count is the panel's (who it went to), not today's. */}
                      <SelectValue>
                        {audience
                          ? editable
                            ? `${audience.label} · ${audience.size.toLocaleString()}`
                            : audience.label
                          : null}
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
                <Field label="Image" optional error={fieldError("imageUrl")}>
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
                <Field label="Heading" htmlFor="heading" error={fieldError("heading")}>
                  <Input
                    id="heading"
                    value={fields.heading}
                    aria-invalid={!!fieldError("heading")}
                    aria-describedby={fieldError("heading") ? "heading-message" : undefined}
                    onChange={(e) => set("heading", e.target.value)}
                    placeholder="Your summer charter is waiting"
                  />
                </Field>
                <Field
                  label="Message"
                  htmlFor="body"
                  error={fieldError("body")}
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
                    aria-invalid={!!fieldError("body")}
                    aria-describedby="body-message"
                    onChange={(e) => set("body", e.target.value)}
                    placeholder={"Hi {{first_name}},\n\nWrite your message here."}
                    className="resize-y"
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  <Field
                    label="Button"
                    htmlFor="button-label"
                    optional
                    error={fieldError("buttonLabel")}
                  >
                    <Input
                      id="button-label"
                      value={fields.buttonLabel ?? ""}
                      aria-invalid={!!fieldError("buttonLabel")}
                      aria-describedby={
                        fieldError("buttonLabel") ? "button-label-message" : undefined
                      }
                      onChange={(e) => set("buttonLabel", e.target.value)}
                      placeholder="Book your trip"
                    />
                  </Field>
                  <Field
                    label="Button link"
                    htmlFor="button-url"
                    optional
                    error={fieldError("buttonUrl")}
                  >
                    <Input
                      id="button-url"
                      value={fields.buttonUrl ?? ""}
                      aria-invalid={!!fieldError("buttonUrl")}
                      aria-describedby={fieldError("buttonUrl") ? "button-url-message" : undefined}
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

      <CampaignSendDialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        title={fields.subject.trim() || label}
        audienceLabel={audience?.label ?? "Everyone"}
        recipients={recipients}
        blockers={blockers}
        pending={pending}
        pendingUnsubscribes={pendingUnsubscribes}
        onAddressSaved={setAddedAddress}
        onSend={runSend}
      />

      <Dialog open={deleteOpen} onOpenChange={(o) => !deleting && setDeleteOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete “{label}”?</DialogTitle>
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
