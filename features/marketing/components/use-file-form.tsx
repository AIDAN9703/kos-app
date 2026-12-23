"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { checkImportListName } from "@/features/marketing/domain/lists";
import { sourceFromFileName } from "@/features/marketing/lib/contact-import";
import {
  FILE_MAX,
  peopleIn,
  readRows,
  type FilePeople,
  type ImportMode,
} from "@/features/marketing/lib/import-file";
import { importContacts, previewImport } from "@/features/marketing/marketing.actions";
import { ONLY_ADD, type AddPeopleForm } from "./add-people-form";
import { FilePreview, FileResult, ImportProgress, type FileCheck } from "./file-preview";
import { checkFile, NOT_STARTED, runFile, type FileProgress } from "./file-run";
import { contacts, fileStoppedLine } from "./screen-words";

/** What the file's contacts become. */
const IMPORT_AS: { value: ImportMode; label: string }[] = [
  { value: "ADD", label: "Subscribed" },
  { value: "OPT_OUT", label: "Unsubscribed" },
];

/** Enter in the list's name never starts the file: only the button does. */
function holdEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Enter") e.preventDefault();
}

/**
 * Add contacts > Import file: choose a CSV, say whether its contacts are
 * subscribed or unsubscribed, name its list (from the file's name to start
 * with) and read what it will do before anything is saved. The file is read
 * in the browser and sent in batches; if one fails the sheet says how far it
 * got, and Resume import picks up from there.
 */
export function useFileForm(): AddPeopleForm {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const [mode, setMode] = useState<ImportMode>("ADD");
  const [list, setList] = useState("");
  const [answer, setAnswer] = useState<{ read: FilePeople; check: FileCheck } | null>(null);
  const [tries, setTries] = useState(0);
  const [progress, setProgress] = useState<FileProgress>(NOT_STARTED);
  const [running, setRunning] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);
  const [done, setDone] = useState<AddPeopleForm["done"]>(null);

  const read = useMemo(() => (file ? peopleIn(file.rows, mode) : null), [file, mode]);
  // An answer counts only for the people it was asked about: another file, or another Import as, asks again.
  const check: FileCheck = answer && answer.read === read ? answer.check : { state: "checking" };

  useEffect(() => {
    if (!read) return;
    let current = true;
    void checkFile({ mode, people: read.people }, previewImport).then(({ would, error }) => {
      if (!current) return;
      setAnswer({
        read,
        check: error === null ? { state: "ready", would } : { state: "failed", error },
      });
    });
    return () => {
      current = false;
    };
  }, [read, mode, tries]);

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    const bytes = await chosen.arrayBuffer().catch(() => null);
    const out = bytes
      ? readRows(new Uint8Array(bytes))
      : ({ ok: false, message: "This file couldn't be opened. Select it again." } as const);
    setUnreadable(out.ok ? null : out.message);
    setFile(out.ok ? { name: chosen.name, rows: out.rows } : null);
    if (out.ok) setList(sourceFromFileName(chosen.name));
  }

  function checkAgain() {
    setAnswer(null);
    setTries((n) => n + 1);
  }

  async function submit() {
    if (!read || !listName.ok) return;
    setRunning(true);
    setStopped(null);
    const out = await runFile(
      { mode, list: listName.name, people: read.people },
      progress,
      importContacts,
      setProgress
    );
    setRunning(false);
    if (out.progress.sent > 0) router.refresh();
    if (out.error === null) {
      setDone(<FileResult mode={mode} list={listName.name} read={read} progress={out.progress} />);
    } else setStopped(fileStoppedLine(out.progress.sent, read.people.length, out.error));
  }

  const listName = checkImportListName(list);
  const started = progress.sent > 0;
  const locked = running || started;
  const optOut = mode === "OPT_OUT";
  const total = read?.people.length ?? 0;
  const changing =
    check.state === "ready" ? total - check.would.unchanged - check.would.leftOut : 0;
  const verb = optOut ? "Unsubscribe" : "Add";

  return {
    description: optOut ? "Imported contacts are unsubscribed from marketing email." : ONLY_ADD,
    submitLabel: started
      ? "Resume import"
      : `${verb} ${file && changing > 0 ? contacts(changing) : "contacts"}`,
    savingLabel: "Importing…",
    saving: running,
    locked,
    submitDisabled: !file || !listName.ok || (!started && changing === 0),
    error: stopped,
    notice: running ? <ImportProgress sent={progress.sent} total={total} /> : null,
    done,
    submit: () => void submit(),
    fields: (
      <>
        <Field
          label="File"
          hint={
            file
              ? null
              : `CSV with an email column, up to ${FILE_MAX.toLocaleString("en-US")} rows.`
          }
          error={unreadable ? <span role="alert">{unreadable}</span> : null}
        >
          {file ? (
            <div className="flex items-center gap-3 rounded-control bg-glass-inset py-2 pl-4 pr-2 ring-1 ring-inset ring-glass-border">
              <FileSpreadsheet aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                disabled={locked}
                onClick={() => picker.current?.click()}
              >
                Replace file
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => picker.current?.click()}
              className="flex h-24 w-full items-center justify-center gap-2 rounded-control border border-dashed border-input text-sm font-medium outline-none transition-colors hover:border-foreground/40 hover:bg-glass-inset focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring"
            >
              <FileSpreadsheet aria-hidden className="size-4 text-muted-foreground" />
              Select CSV file
            </button>
          )}
          <input
            ref={picker}
            type="file"
            aria-label="CSV file"
            // Excel files can be picked so the sheet can say to save them as CSV.
            accept=".csv,text/csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </Field>
        <Field label="Import as">
          <SegmentedPills
            label="Import as"
            options={IMPORT_AS}
            value={mode}
            onChange={setMode}
            disabled={locked}
          />
        </Field>
        {file ? (
          <Field
            label="List name"
            htmlFor="file-list"
            error={listName.ok ? null : listName.message}
          >
            <Input
              id="file-list"
              value={list}
              disabled={locked}
              aria-invalid={!listName.ok}
              aria-describedby={listName.ok ? undefined : "file-list-message"}
              onKeyDown={holdEnter}
              onChange={(e) => setList(e.target.value)}
            />
          </Field>
        ) : null}
        {read ? <FilePreview mode={mode} read={read} check={check} onRetry={checkAgain} /> : null}
      </>
    ),
  };
}
