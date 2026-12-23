"use client";

import { useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Upload, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Field, FieldGroup } from "@/shared/components/ui/field";
import { FormSheet } from "@/shared/components/FormSheet";
import { useToast } from "@/shared/lib/hooks/use-toast";
import {
  buildImport,
  parseCsv,
  sourceFromFileName,
  type ImportResult,
} from "@/features/marketing/lib/contact-import";
import {
  checkImportListName,
  MAX_CONSENT_HOW,
  MAX_CONSENT_WHEN,
} from "@/features/marketing/domain/lists";
import type { ImportOutcome, ImportPreview } from "@/features/marketing/marketing.types";
import { importContacts, previewImport } from "@/features/marketing/marketing.actions";

interface PendingFile {
  key: string;
  fileName: string;
  list: string;
  how: string;
  when: string;
  result: ImportResult | null;
  preview: ImportPreview | null;
}

/** Contacts per request: each batch is one transaction on the server. */
const BATCH = 100;

const HOW_MIN = 3;
const WHEN_MIN = 2;

function fileProblem(f: PendingFile): string | null {
  const list = checkImportListName(f.list);
  if (!list.ok) return list.message;
  if (f.how.trim().length < HOW_MIN) return "Say how these people agreed to marketing email.";
  if (f.when.trim().length < WHEN_MIN) return "Say when these people agreed to marketing email.";
  return null;
}

/** Enter in a field never starts the bulk import: only the Import button does. */
function holdEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Enter") e.preventDefault();
}

/**
 * CSV import (rule 14.2). Each file becomes a list, named from the file
 * (Google Sheets tabs come out as "Doc - Tab.csv"), and the team says how
 * and when those people agreed: every contact keeps it as its consent record. Files are
 * read in the browser and shown as counts before anything is saved: typos are
 * fixed; invalid addresses, spam, duplicates and anyone under 18 are left
 * out. Nobody who unsubscribed is signed up again.
 */
export function ImportContactsSheet() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const busy = progress !== null;
  const update = (key: string, patch: Partial<PendingFile>) =>
    setFiles((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const added: PendingFile[] = [];
    for (const file of Array.from(list)) {
      const result = buildImport(parseCsv(await file.text()));
      added.push({
        key: `${file.name}-${file.size}-${Date.now()}`,
        fileName: file.name,
        list: sourceFromFileName(file.name),
        how: "",
        when: "",
        result,
        preview: null,
      });
    }
    setFiles((prev) => [...prev, ...added]);
    for (const f of added) {
      if (!f.result) continue;
      const res = await previewImport(f.result.contacts.slice(0, 20000).map((c) => c.email));
      if (res.success && res.data) update(f.key, { preview: res.data });
    }
  }

  async function runImport() {
    const ready = files.filter((f) => f.result && f.result.contacts.length > 0);
    const total = ready.reduce((n, f) => n + (f.result?.contacts.length ?? 0), 0);
    const sum: ImportOutcome = {
      added: 0,
      subscribed: 0,
      alreadySubscribed: 0,
      keptUnsubscribed: 0,
      skipped: 0,
    };
    let done = 0;
    setProgress({ done, total });
    for (const f of ready) {
      const contacts = f.result!.contacts;
      for (let i = 0; i < contacts.length; i += BATCH) {
        const res = await importContacts({
          list: f.list,
          how: f.how,
          when: f.when,
          contacts: contacts.slice(i, i + BATCH),
        });
        if (!res.success || !res.data) {
          setProgress(null);
          toast({
            title: `${f.fileName} stopped at ${i.toLocaleString()} of ${contacts.length.toLocaleString()}`,
            description: `${res.error ?? "Something went wrong."} Import it again to finish: nobody is added twice.`,
            variant: "destructive",
          });
          router.refresh();
          return;
        }
        for (const k of Object.keys(sum) as (keyof ImportOutcome)[]) sum[k] += res.data[k];
        done += Math.min(BATCH, contacts.length - i);
        setProgress({ done, total });
      }
    }
    setProgress(null);
    setFiles([]);
    setOpen(false);
    const joined = sum.added + sum.subscribed;
    const notes = [
      sum.alreadySubscribed > 0 &&
        `${sum.alreadySubscribed.toLocaleString()} were already subscribed.`,
      sum.keptUnsubscribed > 0 &&
        `${sum.keptUnsubscribed.toLocaleString()} had unsubscribed and stay that way.`,
      "Sync before sending.",
    ].filter(Boolean);
    toast({
      title: `${joined.toLocaleString()} contacts subscribed`,
      description: notes.join(" "),
    });
    router.refresh();
  }

  const ready = files.filter((f) => f.result && f.result.contacts.length > 0);
  const blocked = ready.length === 0 || ready.some((f) => fileProblem(f) !== null);
  const count = ready.reduce((n, f) => n + (f.result?.contacts.length ?? 0), 0);

  return (
    <>
      {/* The toolbar's size, as Sync and Check unsubscribes beside it. */}
      <Button variant="glass" size="pill" onClick={() => setOpen(true)}>
        <Upload />
        Import CSV
      </Button>
      <FormSheet
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        size="lg"
        title="Import contacts"
        description="Only people who agreed to marketing email from KOS Yachts. One list per file."
        submitLabel={ready.length === 0 ? "Import" : `Import ${count.toLocaleString()} contacts`}
        savingLabel={
          progress
            ? `Importing… ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`
            : "Importing…"
        }
        saving={busy}
        submitDisabled={blocked}
        onSubmit={() => void runImport()}
      >
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-input px-4 py-8 text-center text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground">
          <Upload className="size-5" />
          Choose CSV files
          <input
            type="file"
            accept=".csv,text/csv"
            multiple
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <p className="-mt-3 text-xs leading-relaxed text-muted-foreground">
          People already in KOS keep their list, and anyone who unsubscribed stays unsubscribed.
        </p>

        {files.map((f) => {
          const skipped = f.result
            ? f.result.skipped.invalid +
              f.result.skipped.spam +
              f.result.skipped.minors +
              f.result.skipped.duplicates
            : 0;
          const listCheck = checkImportListName(f.list);
          return (
            <FieldGroup
              key={f.key}
              title={<span className="block truncate">{f.fileName}</span>}
              aside={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-round"
                  aria-label={`Remove ${f.fileName}`}
                  disabled={busy}
                  onClick={() => setFiles((prev) => prev.filter((p) => p.key !== f.key))}
                  className="-my-1.5"
                >
                  <X className="size-4" />
                </Button>
              }
            >
              {f.result ? (
                <>
                  <Field
                    label="List name"
                    htmlFor={`list-${f.key}`}
                    error={!listCheck.ok && f.list.trim() ? listCheck.message : null}
                  >
                    <Input
                      id={`list-${f.key}`}
                      value={f.list}
                      disabled={busy}
                      aria-invalid={!listCheck.ok && !!f.list.trim()}
                      onKeyDown={holdEnter}
                      onChange={(e) => update(f.key, { list: e.target.value })}
                    />
                  </Field>
                  <Field label="How did they agree to marketing email?" htmlFor={`how-${f.key}`}>
                    <Input
                      id={`how-${f.key}`}
                      value={f.how}
                      disabled={busy}
                      maxLength={MAX_CONSENT_HOW}
                      placeholder="Ticked the newsletter box on the waiver"
                      onKeyDown={holdEnter}
                      onChange={(e) => update(f.key, { how: e.target.value })}
                    />
                  </Field>
                  <Field
                    label="When did they agree?"
                    htmlFor={`when-${f.key}`}
                    hint="Kept with each contact, with how they agreed, as the record of their consent."
                  >
                    <Input
                      id={`when-${f.key}`}
                      value={f.when}
                      disabled={busy}
                      maxLength={MAX_CONSENT_WHEN}
                      placeholder="Mar 2026, or 2023 to 2025"
                      onKeyDown={holdEnter}
                      onChange={(e) => update(f.key, { when: e.target.value })}
                    />
                  </Field>
                  <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-[13px]">
                    <dt className="text-muted-foreground">Rows</dt>
                    <dd className="text-right tabular-nums text-foreground">
                      {f.result.rows.toLocaleString()}
                    </dd>
                    <dt className="text-muted-foreground">Valid addresses</dt>
                    <dd className="text-right tabular-nums text-foreground">
                      {f.result.contacts.length.toLocaleString()}
                    </dd>
                    <dt className="text-muted-foreground">Already subscribed</dt>
                    <dd className="text-right tabular-nums text-foreground">
                      {f.preview?.subscribed.toLocaleString() ?? "…"}
                    </dd>
                    <dt className="text-muted-foreground">Unsubscribed before, left out</dt>
                    <dd className="text-right tabular-nums text-foreground">
                      {f.preview?.unsubscribed.toLocaleString() ?? "…"}
                    </dd>
                    <dt className="text-muted-foreground">Left out of the file</dt>
                    <dd className="text-right tabular-nums text-foreground">
                      {skipped.toLocaleString()}
                    </dd>
                  </dl>
                  {skipped > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {[
                        f.result.skipped.invalid && `${f.result.skipped.invalid} invalid`,
                        f.result.skipped.spam &&
                          `${f.result.skipped.spam} spam or system addresses`,
                        f.result.skipped.minors && `${f.result.skipped.minors} under 18`,
                        f.result.skipped.duplicates &&
                          `${f.result.skipped.duplicates} repeated in the file`,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                      .
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-destructive">No email column found in this file.</p>
              )}
            </FieldGroup>
          );
        })}
      </FormSheet>
    </>
  );
}
