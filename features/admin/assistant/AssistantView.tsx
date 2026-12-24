"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useChat } from "@ai-sdk/react";
import { APICallError, DefaultChatTransport, isToolUIPart } from "ai";
import { motion, AnimatePresence } from "framer-motion";
import {
  Anchor,
  ArrowUp,
  Check,
  ChartNoAxesColumn,
  CircleDollarSign,
  Copy,
  Loader2,
  Plus,
  Radar,
  Sparkles,
  Square,
  TrendingUp,
  Users,
} from "lucide-react";

import { aiFailureWords } from "@/features/ai/domain/ai-words";
import { useCopy } from "@/shared/lib/hooks/use-copy";
import { cn } from "@/shared/lib/utils/general-utils";
import { AnswerMarkdown } from "./AnswerMarkdown";
import { QUESTION_MAX, recentTurns, type AgentMessage } from "./conversation";

/* ── Quick prompts: a name on the button, the full question in the chat ── */
const QUICK_PROMPTS = [
  {
    icon: Radar,
    label: "Today's briefing",
    prompt:
      "What's going on today? Give me the desk briefing: departures, anything that needs attention, new leads, money owed.",
    tone: "from-fuchsia-500/25 to-fuchsia-500/5 text-fuchsia-300 group-hover:from-fuchsia-500/40",
  },
  {
    icon: CircleDollarSign,
    label: "Open balances",
    prompt: "Which booked trips still owe money, how much, and when do they sail?",
    tone: "from-emerald-500/25 to-emerald-500/5 text-emerald-300 group-hover:from-emerald-500/40",
  },
  {
    icon: TrendingUp,
    label: "Last month's results",
    prompt: "How did last month do versus the month before: GMV, revenue and trip count?",
    tone: "from-amber-400/25 to-amber-400/5 text-amber-300 group-hover:from-amber-400/40",
  },
  {
    icon: Anchor,
    label: "Trips missing a captain",
    prompt:
      "Which trips in the next 14 days are still missing a captain, an owner confirmation or money?",
    tone: "from-rose-500/25 to-rose-500/5 text-rose-300 group-hover:from-rose-500/40",
  },
  {
    icon: Users,
    label: "New leads this week",
    prompt:
      "Show me the leads that came in this week: who they are, where from, and whether anyone has claimed them.",
    tone: "from-cyan-400/25 to-cyan-400/5 text-cyan-300 group-hover:from-cyan-400/40",
  },
] as const;

/** Only for those whose role reads Marketing. */
const MARKETING_PROMPT = {
  icon: ChartNoAxesColumn,
  label: "Campaign results",
  prompt:
    "How did our latest campaigns do: people reached, open and click rates, and bookings with their offer codes?",
  tone: "from-violet-500/25 to-violet-500/5 text-violet-300 group-hover:from-violet-500/40",
} as const;

type QuickPrompt = (typeof QUICK_PROMPTS)[number] | typeof MARKETING_PROMPT;

/* ── Tool-call labels shown as the assistant works ───────────────────── */
const TOOL_LABELS: Record<string, { running: string; done: string; tone: string }> = {
  search_trips: {
    running: "Searching trips",
    done: "Searched trips",
    tone: "bg-cyan-400/15 text-cyan-300",
  },
  get_trip: { running: "Opening trip", done: "Read trip", tone: "bg-sky-400/15 text-sky-300" },
  search_inquiries: {
    running: "Searching leads",
    done: "Searched leads",
    tone: "bg-emerald-500/15 text-emerald-300",
  },
  monthly_summary: {
    running: "Adding up the months",
    done: "Added up the months",
    tone: "bg-amber-400/15 text-amber-300",
  },
  upcoming_departures: {
    running: "Checking departures",
    done: "Checked departures",
    tone: "bg-fuchsia-500/15 text-fuchsia-300",
  },
  action_queue: {
    running: "Scanning the queue",
    done: "Scanned the queue",
    tone: "bg-rose-500/15 text-rose-300",
  },
  fleet_leaders: {
    running: "Ranking the fleet",
    done: "Ranked the fleet",
    tone: "bg-violet-500/15 text-violet-300",
  },
  campaign_results: {
    running: "Checking campaigns",
    done: "Checked campaigns",
    tone: "bg-violet-500/15 text-violet-300",
  },
  list_offers: {
    running: "Checking offers",
    done: "Checked offers",
    tone: "bg-amber-400/15 text-amber-300",
  },
};

const NOT_SET_UP = aiFailureWords("NOT_SET_UP", "KOS Agent");
const NOT_REACHED = "KOS Agent couldn't be reached. Check your connection and try again.";

/** Mostly answered before the route (proxy.ts), in words that aren't for people. */
const NO_ACCESS: Record<number, string> = {
  401: "Your session has ended. Sign in again.",
  403: "Your access level doesn't include KOS Agent.",
};

/** The route's own refusals and errors come as sentences; the rest is the network's or the host's. */
function errorWords(error: Error): string {
  if (!APICallError.isInstance(error)) {
    return error instanceof TypeError ? NOT_REACHED : error.message;
  }
  const status = error.statusCode ?? 500;
  return NO_ACCESS[status] ?? (status < 500 ? error.message : NOT_REACHED);
}

export function AssistantView({
  greeting,
  configured,
  readsMarketing,
  question = "",
}: {
  /** "Good morning, Robin", by the team's clock. */
  greeting: string;
  configured: boolean;
  /** May ask about campaigns and offers. */
  readsMarketing: boolean;
  /** A question to start from (search's "Ask KOS"): typed in, not sent. */
  question?: string;
}) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport<AgentMessage>({
        api: "/api/admin/assistant",
        prepareSendMessagesRequest: ({ messages: all }) => ({
          body: { messages: recentTurns(all) },
        }),
      }),
    []
  );
  const { messages, sendMessage, setMessages, status, stop, error } = useChat({ transport });
  const prompts: readonly QuickPrompt[] = readsMarketing
    ? [...QUICK_PROMPTS, MARKETING_PROMPT]
    : QUICK_PROMPTS;
  const [input, setInput] = useState(question);
  const [askedFor, setAskedFor] = useState(question);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Asked again from search while the page is open: the new question replaces what's typed.
  if (question !== askedFor) {
    setAskedFor(question);
    if (question) setInput(question);
  }

  // A question from search is ready to send: put the cursor at its end.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el || !askedFor) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [askedFor]);

  // Grow with the text, up to the max-h the class sets.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [input]);
  const busy = status === "submitted" || status === "streaming";
  const empty = messages.length === 0;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy || !configured) return;
    void sendMessage({ text: trimmed });
    setInput("");
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  }

  // Full bleed over the page area's padding (AdminShell), so the transcript
  // scrolls at the page's edge; each row takes the top bar's gutters back
  // (px-4 md:px-6 xl:px-12, GlassPage's frame), so New chat lines up under
  // the account button and the composer sits the page's 16/24px off the foot.
  return (
    <div className="relative -mx-4 -my-4 flex min-h-0 flex-1 flex-col md:-mx-6 md:-my-6 xl:-mx-12">
      {/* Top bar: New chat once a conversation exists */}
      <div className="relative z-10 px-4 py-3 md:px-6 xl:px-12">
        <div className="mx-auto flex min-h-9 w-full max-w-[1680px] items-center justify-end gap-2">
          {!configured ? (
            <span className="rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning">
              {NOT_SET_UP}
            </span>
          ) : null}
          {!empty ? (
            <button
              type="button"
              onClick={() => {
                stop();
                setMessages([]);
                setInput("");
              }}
              className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              New chat
            </button>
          ) : null}
        </div>
      </div>

      {/* Transcript / hero */}
      <div
        ref={scrollRef}
        className="relative z-10 min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 xl:px-12"
      >
        {empty ? (
          <Hero greeting={greeting} prompts={prompts} disabled={!configured} onPick={send} />
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6">
            {messages.map((m) => (
              <MessageRow
                key={m.id}
                message={m}
                answering={status === "streaming" && m === messages.at(-1)}
              />
            ))}
            {status === "submitted" ? <ThinkingRow /> : null}
            {error ? (
              <p
                role="alert"
                className="rounded-xl bg-destructive-soft px-4 py-3 text-sm text-destructive"
              >
                {errorWords(error)}
              </p>
            ) : null}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="relative z-10 px-4 pt-2 pb-4 md:px-6 md:pb-6 xl:px-12">
        <form onSubmit={onSubmit} className="mx-auto max-w-3xl">
          <div
            className={cn(
              "group relative rounded-2xl p-px transition-shadow",
              "bg-linear-to-r from-fuchsia-500/50 via-violet-500/40 to-cyan-400/50",
              "focus-within:shadow-[0_0_0_1px_rgb(167_139_250),0_0_44px_-8px_rgb(167_139_250)]"
            )}
          >
            <div className="flex items-end gap-2 rounded-[15px] bg-background/90 px-3 py-2 backdrop-blur">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={QUESTION_MAX}
                aria-label="Message KOS Agent"
                placeholder={busy ? "Working…" : "Ask about trips, leads and money"}
                disabled={busy || !configured}
                className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-1 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => stop()}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-foreground transition-colors hover:bg-foreground/20"
                  aria-label="Stop"
                >
                  <Square className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() || !configured}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-violet-500 to-fuchsia-500 text-white shadow-[0_6px_20px_-6px_rgb(217_70_239)] transition-all hover:brightness-110 disabled:opacity-30 disabled:shadow-none"
                  aria-label="Send"
                >
                  <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
                </button>
              )}
            </div>
          </div>

          <p className="mt-2 px-1 text-center text-xs text-muted-foreground/80">
            Read-only. Answers come from live data.
          </p>

          {/* Quick prompts live under the composer once a chat has started */}
          {!empty ? (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1 hide-scrollbar">
              {prompts.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  disabled={busy}
                  onClick={() => send(q.prompt)}
                  className="shrink-0 rounded-full bg-foreground/[0.06] px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-violet-500/20 hover:text-violet-200 disabled:opacity-40"
                >
                  {q.label}
                </button>
              ))}
            </div>
          ) : null}
        </form>
      </div>
    </div>
  );
}

/* ── Empty state: the orb + the quick prompts ───────────────────────── */
function Hero({
  greeting,
  prompts,
  disabled,
  onPick,
}: {
  greeting: string;
  prompts: readonly QuickPrompt[];
  disabled: boolean;
  onPick: (p: string) => void;
}) {
  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center text-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="relative mb-8 flex h-28 w-28 items-center justify-center"
      >
        {/* Spinning conic ring */}
        <div className="absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,rgb(244_114_182)_0%,rgb(167_139_250)_25%,rgb(34_211_238)_50%,rgb(251_191_36)_75%,rgb(244_114_182)_100%)] opacity-90 [mask:radial-gradient(farthest-side,transparent_calc(100%-2.5px),#000_calc(100%-2.5px))]" />
        {/* Glow core */}
        <div className="absolute inset-2 rounded-full bg-linear-to-br from-fuchsia-500/40 via-violet-500/30 to-cyan-400/40 blur-xl" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-linear-to-br from-fuchsia-500 via-violet-500 to-cyan-400 shadow-[0_0_70px_-8px_rgb(167_139_250)]">
          <Sparkles className="h-7 w-7 text-white" strokeWidth={2.25} />
        </div>
      </motion.div>

      <motion.h1
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.5 }}
        className="bg-linear-to-r from-fuchsia-300 via-violet-200 to-cyan-300 bg-clip-text text-3xl font-semibold tracking-tight text-transparent sm:text-4xl"
      >
        {greeting}
      </motion.h1>
      <motion.p
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.25, duration: 0.5 }}
        className="mt-3 max-w-md text-sm text-muted-foreground sm:text-base"
      >
        KOS Agent answers questions about trips, leads, money and departures.
      </motion.p>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4, duration: 0.5 }}
        className="mt-10 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
      >
        {prompts.map((q, i) => {
          const Icon = q.icon;
          return (
            <motion.button
              key={q.label}
              type="button"
              disabled={disabled}
              onClick={() => onPick(q.prompt)}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.45 + i * 0.05 }}
              whileHover={{ y: -2 }}
              className="group flex items-center gap-3 rounded-xl border border-border/50 disabled:pointer-events-none disabled:opacity-50 bg-card/60 px-4 py-3 text-left text-sm backdrop-blur transition-all hover:-translate-y-px hover:border-violet-400/50 hover:bg-violet-500/10 hover:shadow-[0_10px_30px_-14px_rgb(167_139_250)]"
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-linear-to-br transition-colors",
                  q.tone
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="font-medium text-foreground">{q.label}</span>
            </motion.button>
          );
        })}
      </motion.div>
    </div>
  );
}

/* ── Message rendering ──────────────────────────────────────────────── */

/** Between a tool and the next words nothing is sent, sometimes for many seconds. */
function isThinking(message: AgentMessage): boolean {
  const last = message.parts.at(-1);
  if (last && isToolUIPart(last)) return last.state.startsWith("output");
  return last?.type !== "text";
}

function MessageRow({ message, answering }: { message: AgentMessage; answering: boolean }) {
  const isUser = message.role === "user";
  if (isUser) {
    const text = message.parts
      .filter((p) => p.type === "text")
      .map((p) => (p as { text: string }).text)
      .join("");
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex justify-end"
      >
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-linear-to-br from-violet-500 to-fuchsia-500 px-4 py-2.5 text-sm text-white shadow-[0_10px_30px_-12px_rgb(217_70_239)]">
          {text}
        </div>
      </motion.div>
    );
  }

  const fullText = message.parts
    .filter((p) => p.type === "text")
    .map((p) => (p as { text: string }).text)
    .join("\n");
  const early = message.metadata?.endedShort;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex gap-3"
    >
      <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-fuchsia-500/30 via-violet-500/30 to-cyan-400/30 text-violet-200 ring-1 ring-violet-400/30">
        <Sparkles className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        {message.parts.map((part, i) => {
          if (part.type === "text") {
            return <AnswerMarkdown key={i} text={part.text} />;
          }
          if (isToolUIPart(part)) {
            return <ToolChip key={i} part={part} answering={answering} />;
          }
          return null;
        })}
        {answering && isThinking(message) ? <ThinkingDots /> : null}
        {early ? (
          <p role="status" className="text-sm text-muted-foreground">
            {aiFailureWords(early, "KOS Agent")}
          </p>
        ) : null}
        {fullText && !answering ? <CopyButton text={fullText} /> : null}
      </div>
    </motion.div>
  );
}

function CopyButton({ text }: { text: string }) {
  const { copied, copy } = useCopy();
  return (
    <button
      type="button"
      onClick={() =>
        void copy(text, {
          title: "Nothing copied",
          description: "Select the text and copy it instead.",
        })
      }
      className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground/70 transition-colors hover:text-foreground"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

function ToolChip({
  part,
  answering,
}: {
  part: { type: string; state: string };
  answering: boolean;
}) {
  const name = part.type.replace(/^tool-/, "");
  const labels = TOOL_LABELS[name] ?? {
    running: `Running ${name}`,
    done: `Ran ${name}`,
    tone: "bg-violet-500/15 text-violet-300",
  };
  const done = part.state === "output-available";
  const failed = part.state === "output-error";
  // An answer that was stopped or dropped leaves its last tool without an ending.
  const running = answering && !done && !failed;
  return (
    <AnimatePresence>
      <motion.span
        initial={{ opacity: 0, x: -6 }}
        animate={{ opacity: 1, x: 0 }}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
          failed
            ? "bg-destructive-soft text-destructive"
            : running
              ? labels.tone
              : "bg-foreground/[0.06] text-muted-foreground"
        )}
      >
        {done ? <Check className="h-3 w-3" /> : null}
        {running ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
        {done
          ? labels.done
          : running
            ? `${labels.running}…`
            : `${labels.running} ${failed ? "failed" : "stopped"}`}
      </motion.span>
    </AnimatePresence>
  );
}

function ThinkingRow() {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-fuchsia-500/30 via-violet-500/30 to-cyan-400/30 text-violet-200 ring-1 ring-violet-400/30">
        <Sparkles className="h-3.5 w-3.5" />
      </span>
      <ThinkingDots />
    </div>
  );
}

function ThinkingDots() {
  return (
    <span className="flex h-7 items-center gap-1">
      <span className="sr-only">Working</span>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            ["bg-fuchsia-400", "bg-violet-400", "bg-cyan-400"][i]
          )}
          animate={{ opacity: [0.3, 1, 0.3] }}
          transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.18 }}
        />
      ))}
    </span>
  );
}
