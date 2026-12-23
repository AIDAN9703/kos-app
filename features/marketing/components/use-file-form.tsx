"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { checkImportListName } from "@/features/marketing/domain/lists";
import { sourceFromFileName } from "@/features/marketing/lib/contact-import";
import {
  peopleIn,
  readRows,
  type FilePeople,
  type ImportMode,
} from "@/features/marketing/lib/import-file";
import { importContacts, previewImport } from "@/features/marketing/marketing.actions";
import type { ImportPreview } from "@/features/marketing/marketing.types";
import { ONLY_ADD, type AddPeopleForm } from "./add-people-form";
import { checkFile, NOT_STARTED, runFile, type FileProgress } from "./file-run";
import {
  fileDoneLine,
  filePreviewLine,
  fileStoppedLine,
  people,
  rowsReadLine,
  toCheckLine,
} from "./screen-words";

/** What the server said about a file's people: how many nothing would happen to. */
export type FileCheck =
  | { state: "checking" }
  | { state: "failed"; error: string }
  | { state: "ready"; would: ImportPreview };

/** Enter in the list's name never starts the file: only the button does. */
function holdEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Enter") e.preventDefault();
}

/** What the chosen file will do, while it's checked, once it is, and when the check failed. */
export function FilePreview({
  mode,
  read,
  check,
  onRetry,
}: {
  mode: ImportMode;
  read: FilePeople;
  check: FileCheck;
  onRetry: () => void;
}) {
  if (check.state === "failed") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
        <span className="min-w-0 text-destructive">{check.error}</span>
        <Button type="button" variant="glass" size="pill-sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  const toCheck = toCheckLine(read.toCheck);
  return (
    <div className="flex flex-col gap-1 text-sm leading-relaxed">
      <p role="status" className="text-foreground">
        {check.state === "checking"
          ? `Checking ${people(read.people.length)}…`
          : filePreviewLine(mode, read, check.would)}
      </p>
      {toCheck ? <p className="break-words text-foreground">{toCheck}</p> : null}
      <p className="text-muted-foreground">{rowsReadLine(read.rows)}</p>
    </div>
  );
}

/**
 * Add people > A file: choose a CSV, name its list (from the file's name to
 * start with), read what it will do, and add everyone or, with the box
 * ticked, unsubscribe everyone. The file is read in the browser and sent in
 * batches; if one fails the sheet says how far it got, and Carry on picks up
 * from there.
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
  const [done, setDone] = useState<string | null>(null);

  const read = useMemo(() => (file ? peopleIn(file.rows, mode) : null), [file, mode]);
  // An answer counts only for the people it was asked about: another file, or the box, asks again.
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
      : ({ ok: false, message: "Couldn't open this file. Choose it again." } as const);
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
      const did = [fileDoneLine(mode, listName.name, out.progress), toCheckLine(read.toCheck)];
      setDone(did.filter(Boolean).join(" "));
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
  const doing = optOut ? "Unsubscribing" : "Adding";

  return {
    description: optOut ? "You can't undo this: only they can sign up again." : ONLY_ADD,
    submitLabel: started
      ? "Carry on"
      : file && changing > 0
        ? `${verb} ${people(changing)}`
        : `${verb} people`,
    savingLabel: `${doing}… ${progress.sent.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`,
    saving: running,
    locked,
    submitDisabled: !file || !listName.ok || (!started && changing === 0),
    error: stopped,
    notice: running ? "Keep this open until it's done." : null,
    done,
    submit: () => void submit(),
    fields: (
      <>
        <Field label="File" error={unreadable}>
          <Button
            type="button"
            variant="glass"
            size="pill"
            className="max-w-full self-start"
            disabled={locked}
            onClick={() => picker.current?.click()}
          >
            <FileSpreadsheet />
            <span className="truncate">{file?.name ?? "Choose a file"}</span>
          </Button>
          <input
            ref={picker}
            type="file"
            // Excel files can be picked so the sheet can say to save them as a CSV.
            accept=".csv,text/csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = "";
            }}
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
        <label className="flex items-center gap-2.5 text-sm">
          <Checkbox
            checked={optOut}
            disabled={locked}
            onCheckedChange={(on) => setMode(on === true ? "OPT_OUT" : "ADD")}
          />
          These people asked not to be emailed
        </label>
        {read ? <FilePreview mode={mode} read={read} check={check} onRetry={checkAgain} /> : null}
      </>
    ),
  };
}
