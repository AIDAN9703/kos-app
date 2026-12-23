"use client";

import type { ReactNode } from "react";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { FieldGroup } from "@/shared/components/ui/field";
import type { FilePeople, ImportMode } from "@/features/marketing/lib/import-file";
import type { ImportPreview } from "@/features/marketing/marketing.types";
import type { FileProgress } from "./file-run";
import {
  contacts,
  fileCounts,
  fileDoneLine,
  keepTheirNoLine,
  toCheckLine,
  type FileCount,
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
 * mistyped. Importing the file again once it's fixed does no harm.
 */
export function linesToCheck(
  read: Pick<FilePeople, "unreadAnswers" | "toCheck" | "mistyped">
): string[] {
  const { unreadAnswers, mistyped } = read;
  const unread = unreadAnswers.map(({ email, answer }) => `${email} ("${answer}")`);
  return [
    unread.length > 0 &&
      `${contacts(unread.length)} left out because the email preference isn't yes or no: ${firstFew(unread)}. Enter yes or no in the file, then import it again.`,
    toCheckLine(read.toCheck),
    mistyped.length === 1 &&
      `1 address may be misspelled and is unsubscribed as written: ${mistyped[0]}. If it's wrong, correct it in the file, then import it again.`,
    mistyped.length > 1 &&
      `${mistyped.length.toLocaleString("en-US")} addresses may be misspelled and are unsubscribed as written: ${firstFew(mistyped)}. Correct the wrong ones in the file, then import it again.`,
  ].filter((line) => typeof line === "string");
}

const quoted = (headings: string[]) => headings.map((heading) => `"${heading}"`).join(" and ");

/** Why a file is held: the columns about email KOS can't read, and what staff change. Null when it isn't. */
export function heldLine(unreadColumns: string[]): string | null {
  if (unreadColumns.length === 0) return null;
  const one = unreadColumns.length === 1;
  return `The ${quoted(unreadColumns)} ${one ? "column doesn't" : "columns don't"} clearly show who opted out. Rename ${one ? "it" : "one"} "Email marketing" with yes or no for each contact, ${one ? "or delete it if it's unrelated" : "and delete the rest"}. Then select the file again.`;
}

/** Facts in the sheet: the label on the left, with a short note under some, the value on the right. */
function Facts({ rows }: { rows: { label: string; note?: string; value: ReactNode }[] }) {
  return (
    <dl className="flex flex-col gap-2.5 text-sm">
      {rows.map(({ label, note, value }) => (
        <div key={label} className="flex items-baseline justify-between gap-4">
          <dt className="min-w-0 text-muted-foreground">
            {label}
            {note ? <span className="block text-xs">{note}</span> : null}
          </dt>
          <dd className="max-w-[60%] shrink-0 break-words text-right font-medium tabular-nums">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What a file will do, or did: the number that matters large, the rest under it. */
function Counts({ counts: [first, ...rest] }: { counts: FileCount[] }) {
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-col gap-0.5">
        <dt className="text-[13px] text-muted-foreground">{first.label}</dt>
        <dd className="text-2xl font-semibold tabular-nums">{first.n.toLocaleString("en-US")}</dd>
      </dl>
      {rest.length > 0 ? (
        <Facts rows={rest.map(({ n, ...row }) => ({ ...row, value: n.toLocaleString("en-US") }))} />
      ) : null}
    </div>
  );
}

/** What to look at in the file, each a row of one amber block. `title` is what the button can't take back. */
function ToCheck({ lines, title }: { lines: string[]; title?: string }) {
  if (lines.length === 0) return null;
  return (
    <Notice
      tone="warning"
      role="status"
      title={<span className="text-sm">{title ?? "Needs review"}</span>}
    >
      <ul className="divide-y divide-border text-sm">
        {lines.map((line) => (
          <li key={line} className="break-words py-2 first:pt-1 last:pb-0">
            {line}
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/** The columns the file was read by, so a wrong one shows before anything is saved. */
function FileDetails({ mode, read }: { mode: ImportMode; read: FilePeople }) {
  const { email, names, birthday } = read.columns;
  const many = (label: string, columns: string[]) =>
    columns.length > 0
      ? [{ label: columns.length === 1 ? label : `${label}s`, value: columns.join(", ") }]
      : [];
  return (
    <FieldGroup title="File details">
      <Facts
        rows={[
          { label: "Rows", value: read.rows.toLocaleString("en-US") },
          { label: "Email column", value: email },
          ...many("Name column", names),
          ...many("Opt-out column", read.readFrom),
          ...many("Birthday column", mode === "ADD" && birthday ? [birthday] : []),
        ]}
      />
    </FieldGroup>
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
      <Notice
        tone="warning"
        role="alert"
        title={<span className="text-sm">This file can&apos;t be imported yet</span>}
      >
        <p className="mt-1 break-words text-sm">{held}</p>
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
  const changed =
    check.state === "ready"
      ? read.people.length - check.would.unchanged - check.would.leftOut
      : null;
  const undoable = mode === "ADD" || !changed;
  // Nothing in the file marks who opted out, so it's everyone in it: said outright, since staff can't undo it.
  const warning = [
    read.readFrom.length === 0 &&
      "No opt-out column found: every contact in the file is unsubscribed.",
    "Only the contact can resubscribe.",
  ].filter((line) => typeof line === "string");
  const keepTheirNo = keepTheirNoLine(mode, read);
  return (
    <>
      <FieldGroup title="Import summary">
        <div role="status">
          {check.state === "checking" ? (
            <p className="text-sm text-muted-foreground">
              {`Checking ${contacts(read.people.length)}…`}
            </p>
          ) : (
            <Counts
              counts={fileCounts(
                mode,
                { changed: changed ?? 0, ...check.would },
                read.skipped,
                false
              )}
            />
          )}
        </div>
        {keepTheirNo ? <p className="text-xs text-muted-foreground">{keepTheirNo}</p> : null}
      </FieldGroup>
      <ToCheck
        lines={[...(undoable ? [] : warning), ...linesToCheck(read)]}
        title={undoable ? undefined : "This can't be undone"}
      />
      <FileDetails mode={mode} read={read} />
    </>
  );
}

/** How far a file has got: the count, and a thin gold bar. */
export function ImportProgress({ sent, total }: { sent: number; total: number }) {
  const share = total > 0 ? Math.round((sent / total) * 100) : 0;
  const count = `${sent.toLocaleString("en-US")} of ${contacts(total)}`;
  return (
    <div className="flex flex-col gap-2">
      {/* The bar says the count to a screen reader when asked, not at every batch. */}
      <p aria-hidden className="flex items-baseline justify-between gap-3 tabular-nums">
        <span className="font-medium">{count}</span>
        <span className="text-muted-foreground">{share}%</span>
      </p>
      <div
        role="progressbar"
        aria-label="Import progress"
        aria-valuenow={share}
        aria-valuetext={count}
        className="h-1.5 overflow-hidden rounded-full bg-chart-muted"
      >
        <div
          className="h-full rounded-full bg-highlight transition-[width] duration-300"
          style={{ width: `${share}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Keep this page open until the import finishes.
      </p>
    </div>
  );
}

/** What a finished file did, and what's left to look at in it. */
export function FileResult({
  mode,
  list,
  read,
  progress,
}: {
  mode: ImportMode;
  list: string;
  read: FilePeople;
  progress: FileProgress;
}) {
  return (
    <>
      <Notice tone="success" role="status" title={<span className="text-sm">Import complete</span>}>
        <p className="break-words text-sm">{fileDoneLine(mode, list, progress.changed)}</p>
      </Notice>
      <Counts counts={fileCounts(mode, progress, read.skipped, true)} />
      <ToCheck lines={linesToCheck(read)} />
    </>
  );
}
