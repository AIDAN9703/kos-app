"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/shared/components/ui/sheet";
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
      "Sync to Resend before sending.",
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
    <Sheet open={open} onOpenChange={(o) => !busy && setOpen(o)}>
      <SheetTrigger asChild>
        <Button variant="glass" size="sm" className="h-9 gap-1.5 px-4">
          <Upload className="h-3.5 w-3.5" />
          Import CSV
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border px-6 py-5 text-left">
          <SheetTitle>Import contacts</SheetTitle>
          <SheetDescription>
            Only people who agreed to marketing email from KOS Yachts. One list per file. People
            already in KOS keep their list, and anyone who unsubscribed stays unsubscribed.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground">
            <Upload className="h-5 w-5" />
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

          {files.map((f) => {
            const skipped = f.result
              ? f.result.skipped.invalid +
                f.result.skipped.spam +
                f.result.skipped.minors +
                f.result.skipped.duplicates
              : 0;
            const listCheck = checkImportListName(f.list);
            return (
              <div key={f.key} className="space-y-3 rounded-xl border border-border p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 truncate text-xs text-muted-foreground">{f.fileName}</p>
                  <button
                    type="button"
                    aria-label={`Remove ${f.fileName}`}
                    disabled={busy}
                    onClick={() => setFiles((prev) => prev.filter((p) => p.key !== f.key))}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {f.result ? (
                  <>
                    <div className="space-y-1.5">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor={`list-${f.key}`}
                      >
                        List name
                      </label>
                      <Input
                        id={`list-${f.key}`}
                        value={f.list}
                        disabled={busy}
                        onChange={(e) => update(f.key, { list: e.target.value })}
                        className="h-9"
                      />
                      {!listCheck.ok && f.list.trim() && (
                        <p className="text-xs text-destructive">{listCheck.message}</p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor={`how-${f.key}`}
                      >
                        How did they agree to marketing email?
                      </label>
                      <Input
                        id={`how-${f.key}`}
                        value={f.how}
                        disabled={busy}
                        maxLength={MAX_CONSENT_HOW}
                        placeholder="Ticked the newsletter box on the waiver"
                        onChange={(e) => update(f.key, { how: e.target.value })}
                        className="h-9"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor={`when-${f.key}`}
                      >
                        When did they agree?
                      </label>
                      <Input
                        id={`when-${f.key}`}
                        value={f.when}
                        disabled={busy}
                        maxLength={MAX_CONSENT_WHEN}
                        placeholder="Mar 2026, or 2023 to 2025"
                        onChange={(e) => update(f.key, { when: e.target.value })}
                        className="h-9"
                      />
                      <p className="text-xs text-muted-foreground">
                        Kept with each contact, with how they agreed, as the record of their
                        consent.
                      </p>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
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
              </div>
            );
          })}
        </div>

        <div className="border-t border-border px-6 py-4">
          <Button
            className="w-full rounded-full"
            disabled={busy || blocked}
            onClick={() => void runImport()}
          >
            {progress
              ? `Importing… ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`
              : ready.length === 0
                ? "Import"
                : `Import ${count.toLocaleString()} contacts`}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
