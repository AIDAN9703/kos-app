"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  accountProblem,
  postDueAt,
  postProblem,
  YOUTUBE_LEFT_OUT,
} from "@/features/marketing/domain/social-shares";
import { CHANNEL_LABEL } from "@/features/marketing/domain/social-posts";
import type { SocialPost } from "@/features/marketing/marketing.types";
import { loadBufferAccounts, schedulePost } from "@/features/marketing/social-shares.actions";
import type { BufferAccount, SocialShare } from "@/features/marketing/social-shares.types";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Skeleton } from "@/shared/components/ui/skeleton";
import type { SocialChannel } from "@/shared/domain/values";
import { teamTime } from "../screen-words";
import { useFocusBack } from "./use-focus-back";

const ATTENTION = "Needs attention";

/** The accounts picked where a channel has more than one, by channel. */
type Picked = Partial<Record<SocialChannel, string>>;

/** The account a channel's post goes to: its only one, or the one picked. */
function accountFor(
  channel: SocialChannel,
  accounts: readonly BufferAccount[],
  picked: Picked
): string | null {
  const of = accounts.filter((a) => a.channel === channel);
  return (of.length === 1 ? of[0].id : picked[channel]) ?? null;
}

/**
 * The confirmation before Buffer gets a post: each account by name, the time, and the image and
 * caption as they go out. The accounts come from Buffer each time it opens, and the server asks
 * for them again. `onDone` gets what came of each channel.
 */
export function BufferDialog({
  post,
  toSend,
  onDone,
  onClose,
}: {
  post: SocialPost;
  toSend: SocialChannel[];
  onDone: (shares: SocialShare[]) => void;
  onClose: () => void;
}) {
  useFocusBack();
  const router = useRouter();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["marketing", "buffer-accounts"],
    queryFn: async () => {
      const result = await loadBufferAccounts().catch(() => null);
      if (!result?.success || !result.data) throw new Error(result?.error);
      return result.data;
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const accounts = isFetching ? null : (data ?? null);
  const [now] = useState(() => new Date());
  const [picked, setPicked] = useState<Picked>({});
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<{ title: string; words: string } | null>(null);

  const problems = (accounts ? toSend : []).flatMap(
    (c) => accountProblem(c, accountFor(c, accounts ?? [], picked), accounts ?? []) ?? []
  );
  // A choice still to make is said when the button is pressed. Anything else takes its place.
  const choosing = toSend.some(
    (c) => !picked[c] && (accounts ?? []).filter((a) => a.channel === c).length > 1
  );
  const stopped = postProblem(post, toSend, now) ?? (choosing ? null : (problems[0] ?? null));

  async function schedule() {
    if (problems.length > 0) return setRefusal({ title: ATTENTION, words: problems[0] });
    setSending(true);
    setRefusal(null);
    const { day, minutes, caption, imageUrl } = post;
    const result = await schedulePost({
      postId: post.id,
      reviewed: { day, minutes, caption, imageUrl },
      accounts: toSend.flatMap((channel) => {
        const bufferChannelId = accountFor(channel, accounts ?? [], picked);
        return bufferChannelId ? [{ channel, bufferChannelId }] : [];
      }),
    }).catch(() => null);
    setSending(false);
    if (result?.success && result.data) return onDone(result.data);
    // Someone else may have changed it or sent it.
    router.refresh();
    setRefusal(
      result
        ? { title: "Post not scheduled", words: result.error ?? "Try again." }
        : { title: "No answer", words: "Reload the page to see if the post was scheduled." }
    );
  }

  const said = stopped ? { title: ATTENTION, words: stopped } : refusal;
  return (
    <Dialog open onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Schedule in Buffer</DialogTitle>
          <DialogDescription>
            Once scheduled, the post can only be changed in Buffer.
          </DialogDescription>
        </DialogHeader>

        {said ? (
          <Notice tone="warning" role="alert" title={said.title} className="text-sm wrap-anywhere">
            {said.words}
          </Notice>
        ) : null}
        {error && !isFetching ? (
          <RetryPill onRetry={() => void refetch()}>
            {error.message || "Couldn't load the accounts"}
          </RetryPill>
        ) : null}

        <dl className="divide-y divide-border border-y border-border">
          {toSend.map((channel) => (
            <Row key={channel} label={CHANNEL_LABEL[channel]}>
              <Account
                channel={channel}
                accounts={accounts?.filter((a) => a.channel === channel) ?? null}
                loading={isFetching}
                picked={picked[channel]}
                disabled={sending}
                onPick={(id) => {
                  setPicked((p) => ({ ...p, [channel]: id }));
                  setRefusal(null);
                }}
              />
            </Row>
          ))}
          {post.channels.includes("YOUTUBE") ? (
            <Row label={CHANNEL_LABEL.YOUTUBE}>
              Not included
              <Sub>{YOUTUBE_LEFT_OUT}</Sub>
            </Row>
          ) : null}
          <Row label="Publish time">{timeOf(post, now)}</Row>
          {post.imageUrl ? (
            <div className="py-3">
              <dt className="text-sm text-muted-foreground">Image</dt>
              <dd className="mt-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- any uploaded URL, whole, as it's published */}
                <img
                  src={post.imageUrl}
                  alt=""
                  className="max-h-56 w-full rounded-card bg-glass-inset object-contain"
                />
              </dd>
            </div>
          ) : null}
          <div className="py-3 text-sm">
            <dt className="text-muted-foreground">Caption</dt>
            <dd className="mt-1.5 whitespace-pre-line wrap-anywhere">{post.caption || "None"}</dd>
          </div>
        </dl>

        <DialogFooter>
          <Button type="button" variant="glass" size="pill" disabled={sending} onClick={onClose}>
            Cancel
          </Button>
          {stopped ? null : (
            <Button
              type="button"
              size="pill"
              disabled={sending || accounts === null}
              onClick={() => void schedule()}
            >
              {sending ? "Scheduling…" : "Schedule post"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function timeOf(post: SocialPost, now: Date): string {
  const dueAt = postDueAt(post);
  return dueAt ? teamTime(dueAt, now) : "None";
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-5 py-3 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium wrap-anywhere">{children}</dd>
    </div>
  );
}

const Sub = ({ children }: { children: ReactNode }) => (
  <span className="mt-0.5 block text-[13px] font-normal text-muted-foreground">{children}</span>
);

/** A channel's account by name, or the choice between several. */
function Account({
  channel,
  accounts,
  loading,
  picked,
  disabled,
  onPick,
}: {
  channel: SocialChannel;
  /** Null until Buffer answers. */
  accounts: BufferAccount[] | null;
  loading: boolean;
  picked: string | undefined;
  disabled: boolean;
  onPick: (id: string) => void;
}) {
  if (loading) {
    return (
      <span role="status">
        <span className="sr-only">Loading account</span>
        <Skeleton className="h-4 w-32" />
      </span>
    );
  }
  if (accounts === null) return "Unavailable";
  if (accounts.length === 0) return "Not connected";
  const account = accounts.length === 1 ? accounts[0] : accounts.find((a) => a.id === picked);
  return (
    <>
      {accounts.length > 1 ? (
        <Select value={picked ?? ""} onValueChange={(id) => id && onPick(id)} disabled={disabled}>
          <SelectTrigger
            aria-label={`${CHANNEL_LABEL[channel]} account`}
            className="w-52 max-w-full"
          >
            <SelectValue placeholder="Select an account">{account?.name}</SelectValue>
          </SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-2rem)]">
            {accounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        account?.name
      )}
      {account?.paused ? <Sub>Queue paused in Buffer</Sub> : null}
    </>
  );
}
