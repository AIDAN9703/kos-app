"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { cn } from "@/shared/lib/utils/general-utils";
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
  filePreviewCounts,
  fileStoppedLine,
  keepTheirNoLine,
  people,
  rowsReadLine,
  toCheckLine,
} from "./screen-words";

/** What the server said about a file's people: how many nothing would happen to. */
export type FileCheck =
  | { state: "checking" }
  | { state: "failed"; error: string }
  | { state: "ready"; would: ImportPreview };

/** How many of the people whose answer can't be read, and of the odd addresses, are written out. */
const SHOWN = 5;

/** "robin@…; dana@…; and 7 more": the first few, for staff to find in their spreadsheet. */
function firstFew(all: string[]): string {
  const more = all.length - SHOWN;
  return [
    ...all.slice(0, SHOWN),
    ...(more > 0 ? [`and ${more.toLocaleString("en-US")} more`] : []),
  ].join("; ");
}

/**
 * What staff have to look at in a file, before it's saved and after: people
 * whose yes or no can't be read, addresses that can't be, and ones that look
 * mistyped. Adding the file again once it's fixed does no harm.
 */
export function linesToCheck(
  read: Pick<FilePeople, "unreadAnswers" | "toCheck" | "mistyped">
): string[] {
  const { unreadAnswers, mistyped } = read;
  const unread = unreadAnswers.map(({ email, answer }) => `${email} ("${answer}")`);
  return [
    unread.length > 0 &&
      `KOS couldn't read the answer of ${people(unread.length)} and left them out: ${firstFew(unread)}. Put a yes or a no there, then add the file again.`,
    toCheckLine(read.toCheck),
    mistyped.length === 1 &&
      `1 address looks mistyped: ${mistyped[0]}. KOS unsubscribes it as it is. If it's wrong, fix it in the file, then add it again.`,
    mistyped.length > 1 &&
      `${mistyped.length.toLocaleString("en-US")} addresses look mistyped: ${firstFew(mistyped)}. KOS unsubscribes them as they are. Fix the wrong ones in the file, then add it again.`,
  ].filter((line) => typeof line === "string");
}

const quoted = (headings: string[]) => headings.map((heading) => `"${heading}"`).join(" and ");

/** Read who said no from "Email Marketing": the columns KOS went by. Null when the file has none. */
export function readFromLine(readFrom: string[]): string | null {
  return readFrom.length === 0 ? null : `Read who said no from ${quoted(readFrom)}.`;
}

/** Why a file is held: the columns about email KOS can't read, and what staff change. Null when it isn't. */
export function heldLine(unreadColumns: string[]): string | null {
  if (unreadColumns.length === 0) return null;
  const one = unreadColumns.length === 1;
  return `KOS can't tell who said no in the ${one ? "column" : "columns"} ${quoted(unreadColumns)}, so nobody in this file is added or unsubscribed yet. Head ${one ? "it" : "one of them"} "Email marketing", with a yes for people who want email and a no for those who don't, ${one ? "or delete it if it's about something else" : "and delete the rest"}. Then choose the file again.`;
}

/** Enter in the list's name never starts the file: only the button does. */
function holdEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Enter") e.preventDefault();
}

/** What to look at in the file, each a row of one orange block. `title` is what the button can't take back. */
export function ToCheck({ lines, title }: { lines: string[]; title?: string }) {
  if (lines.length === 0 && !title) return null;
  return (
    <Notice tone="warning" role="status" title={title ?? "Look at this in your file"}>
      <ul className="divide-y divide-border text-meta">
        {lines.map((line) => (
          <li key={line} className="break-words py-2 first:pt-1 last:pb-0">
            {line}
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/** What the chosen file will do, while it's checked, once it is, and why it can't be used. */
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
  const held = heldLine(read.unreadColumns);
  if (held) {
    return (
      <Notice tone="warning" role="alert" title="KOS can't use this file yet">
        <p className="mt-1 break-words text-meta">{held}</p>
      </Notice>
    );
  }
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
  const counts = check.state === "ready" ? filePreviewCounts(mode, read, check.would) : [];
  const undoable = mode === "ADD" || counts.length === 0 || counts[0].n === 0;
  return (
    <div className="flex flex-col gap-4">
      <div role="status">
        {check.state === "checking" ? (
          <p>{`Checking ${people(read.people.length)}…`}</p>
        ) : (
          <ul className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2.5">
            {counts.map(({ n, words, why }, i) => (
              <li key={words} className="col-span-2 grid grid-cols-subgrid items-baseline">
                <span
                  className={cn(
                    "text-right font-semibold tabular-nums",
                    i === 0 ? "text-heading" : "text-lead text-muted-foreground"
                  )}
                >
                  {n.toLocaleString("en-US")}
                </span>
                <span className={i === 0 ? "font-semibold" : undefined}>
                  {words}
                  {why ? (
                    <span className="block text-meta text-muted-foreground">{why}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ToCheck
        lines={[...(undoable ? [] : ["Only they can sign up again."]), ...linesToCheck(read)]}
        title={undoable ? undefined : "You can't undo this"}
      />
      <p className="break-words text-meta text-muted-foreground">
        {[rowsReadLine(read.rows), readFromLine(read.readFrom), keepTheirNoLine(mode, read)]
          .filter(Boolean)
          .join(" ")}
      </p>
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
  const [done, setDone] = useState<AddPeopleForm["done"]>(null);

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
      setDone({
        did: fileDoneLine(mode, listName.name, out.progress),
        toCheck: linesToCheck(read),
      });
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
    description: optOut ? "KOS unsubscribes them and keeps it that way." : ONLY_ADD,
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
