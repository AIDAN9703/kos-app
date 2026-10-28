"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Clock, Loader2, Phone } from "lucide-react";
import { useNeedsYou, useRefreshNeedsYou } from "@/features/admin/hooks/useNeedsYou";
import { useNeedsYouScope } from "@/features/admin/hooks/useNeedsYouScope";
import { useNow } from "@/features/admin/hooks/useNow";
import { MarkSentButton } from "@/features/owner-payouts/components/MarkSentButton";
import { forViewer, groupNeedsYou, timeLeft } from "@/features/reports/domain/needs-you";
import type { NeedsYouRow, NeedsYouScope, NeedsYouVM } from "@/features/reports/today.types";
import { TripRunnerProvider, useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import { sendBalanceLinkAction } from "@/features/trips/trip.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { AnswerForOwnerDialog } from "@/features/trips/components/AnswerForOwnerDialog";
import { AssignCaptainDialog, NudgeDialog } from "./needs-you-dialogs";
import { AssigneeAvatar, GroupDot, KindChip } from "./needs-you-parts";

/** Rows shown per group before "+3 more". */
const PER_GROUP = 5;

const goldButton =
  "h-10 flex-1 rounded-full px-[18px] font-semibold shadow-[0_10px_28px_-12px_var(--primary)] md:flex-none";

/** The row's text: a link to its record that covers the whole row (the buttons sit above it). */
function RowLink({ row, children }: { row: NeedsYouRow; children: React.ReactNode }) {
  const className =
    "min-w-0 flex-[1_1_220px] text-sm leading-snug outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring";
  return row.href.startsWith("http") ? (
    <a href={row.href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <Link href={row.href} className={className}>
      {children}
    </Link>
  );
}

/** Send the balance link at once, as Trips' Next and the trip page's header do. */
function SendBalanceNow({
  action,
  onDone,
}: {
  action: Extract<NeedsYouRow["action"], { do: "send-balance-link" }>;
  onDone: () => void;
}) {
  const run = useTripRunner();
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    const r = await run(() => sendBalanceLinkAction({ tripId: action.tripId, email: action.email, sms: action.sms }));
    setBusy(false);
    if (r.ok) onDone();
  }
  return (
    <Button type="button" onClick={() => void send()} disabled={busy} className={goldButton}>
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      {action.label}
    </Button>
  );
}

/** The gold button: a page to open, a send, or a dialog for the job (Mark sent has its own). */
function RowAction({ row, onAct, onDone }: { row: NeedsYouRow; onAct: () => void; onDone: () => void }) {
  const a = row.action;
  if (a.do === "send-balance-link") return <SendBalanceNow action={a} onDone={onDone} />;
  if (a.do === "open") {
    return (
      <Button asChild className={goldButton}>
        {a.external ? (
          <a href={a.href} target="_blank" rel="noopener noreferrer">
            {a.label}
          </a>
        ) : (
          <Link href={a.href}>{a.label}</Link>
        )}
      </Button>
    );
  }
  if (a.do === "mark-sent") {
    return (
      <MarkSentButton
        className={goldButton}
        target={{
          ownerAccountId: a.ownerAccountId,
          ownerName: a.ownerName,
          tripBoatId: a.tripBoatId,
          tripLabel: `${a.tripRef} · ${a.boatName}`,
          zelleContact: a.zelleContact,
          amountCents: a.amountCents,
        }}
      />
    );
  }
  return (
    <Button type="button" aria-haspopup="dialog" onClick={onAct} className={goldButton}>
      {a.label}
    </Button>
  );
}

function NeedsYouItem({
  row,
  now,
  onAct,
  onDone,
}: {
  row: NeedsYouRow;
  now: Date;
  onAct: () => void;
  onDone: () => void;
}) {
  const left = row.deadline ? timeLeft(row.at, now) : null;
  return (
    <li className="relative flex min-h-14 flex-wrap items-center gap-x-3.5 gap-y-2 rounded-2xl bg-glass-inset py-2 pl-3.5 pr-2.5 transition-colors hover:bg-glass-strong">
      <KindChip kind={row.kind} />
      <RowLink row={row}>
        <span className="font-semibold text-foreground">{row.title}</span>
        {row.detail ? <span className="text-muted-foreground"> · {row.detail}</span> : null}
      </RowLink>
      {left ? (
        <span
          aria-label={`${left} left`}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold tabular-nums text-warning"
        >
          <Clock className="size-4" aria-hidden />
          {left}
        </span>
      ) : null}
      {row.assignee ? <AssigneeAvatar name={row.assignee.name} /> : null}
      <span className="relative z-10 flex w-full items-center gap-2 md:ml-auto md:w-auto">
        {row.call ? (
          <Button
            asChild
            variant="glass"
            className="h-10 gap-2 rounded-full border-0 px-4 font-semibold"
          >
            <a href={`tel:${row.call}`}>
              <Phone aria-hidden />
              Call
            </a>
          </Button>
        ) : null}
        <RowAction row={row} onAct={onAct} onDone={onDone} />
      </span>
    </li>
  );
}

/**
 * Needs you (PORTALS 9.1): one row per job, grouped Now, Today and This week,
 * five to a group and then "+3 more". Each row has a kind chip, a sentence,
 * a countdown when there's a deadline, who's Assigned, and one gold button
 * (a Call beside it for an owner). The whole row opens the record. A button
 * with a dialog does the job here; the row then leaves with a toast.
 *
 * Mine or Everyone is remembered per viewer; the bell follows it. The list is
 * the bell's too (one cache): the page's own read fills it.
 */
export function NeedsYou({
  initial,
  nextDeparture,
}: {
  initial: NeedsYouVM;
  nextDeparture: string | null;
}) {
  const { data } = useNeedsYou(initial);
  const vm = data ?? initial;
  const now = useNow(vm.generatedAt);
  const [scope, setScope] = useNeedsYouScope(vm.viewerUserId);
  const refresh = useRefreshNeedsYou();
  // Rows done here, and when: hidden until a read made after that shows the truth.
  const [done, setDone] = useState<ReadonlyMap<string, number>>(new Map());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [acting, setActing] = useState<NeedsYouRow | null>(null);

  const read = vm.generatedAt.getTime();
  const rows = forViewer(vm.rows, scope, vm.viewerUserId).filter((r) => {
    const at = done.get(r.id);
    return at === undefined || read > at;
  });
  const groups = groupNeedsYou(rows, now, Number.POSITIVE_INFINITY);

  function finished(row: NeedsYouRow) {
    setDone((prev) => new Map(prev).set(row.id, Date.now()));
    refresh();
  }
  const close = (open: boolean) => {
    if (!open) setActing(null);
  };

  return (
    <TripRunnerProvider>
      <div id="needs-you" className="scroll-mt-24">
        <GlassPanel
          title="Needs you"
          aside={
            <SegmentedPills<NeedsYouScope>
              label="Whose jobs"
              size="sm"
              value={scope}
              onChange={setScope}
              options={[
                { value: "mine", label: "Mine" },
                { value: "everyone", label: "Everyone" },
              ]}
            />
          }
          className="gap-4 p-5 md:p-6"
        >
          {groups.length === 0 ? (
            <p className="flex items-center gap-2.5 px-1 py-4 text-sm text-muted-foreground">
              <Check className="size-4 shrink-0 text-success" aria-hidden />
              Nothing needs you.{nextDeparture ? ` Next departure ${nextDeparture}.` : ""}
            </p>
          ) : (
            groups.map((g) => {
              const open = expanded.has(g.group);
              const shown = open ? g.rows : g.rows.slice(0, PER_GROUP);
              const more = g.rows.length - PER_GROUP;
              return (
                <section key={g.group} aria-label={g.label} className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 px-1 text-[13px] font-semibold text-foreground/85">
                    <GroupDot group={g.group} />
                    {g.label}
                  </h3>
                  <ul className="flex flex-col gap-2">
                    {shown.map((r) => (
                      <NeedsYouItem
                        key={r.id}
                        row={r}
                        now={now}
                        onAct={() => setActing(r)}
                        onDone={() => finished(r)}
                      />
                    ))}
                  </ul>
                  {more > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => {
                          const next = new Set(prev);
                          if (open) next.delete(g.group);
                          else next.add(g.group);
                          return next;
                        })
                      }
                      className="self-start rounded-full bg-glass-inset px-3.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {open ? "Show fewer" : `+${more} more`}
                    </button>
                  ) : null}
                </section>
              );
            })
          )}
        </GlassPanel>
      </div>

      {acting?.action.do === "answer-for-owner" ? (
        <AnswerForOwnerDialog
          key={acting.id}
          target={{
            tripId: acting.action.tripId,
            tripBoatId: acting.action.tripBoatId,
            stage: acting.action.stage,
            ownerLabel: acting.action.ownerName,
            fleet: acting.action.fleet,
            detail: acting.detail ?? acting.action.boatName,
          }}
          open
          onOpenChange={close}
          onDone={() => finished(acting)}
        />
      ) : null}
      {acting?.action.do === "assign-captain" ? (
        <AssignCaptainDialog
          key={acting.id}
          action={acting.action}
          open
          onOpenChange={close}
          onDone={() => finished(acting)}
        />
      ) : null}
      {acting?.action.do === "nudge" ? (
        <NudgeDialog
          key={acting.id}
          action={acting.action}
          open
          onOpenChange={close}
          onDone={() => finished(acting)}
        />
      ) : null}
    </TripRunnerProvider>
  );
}
