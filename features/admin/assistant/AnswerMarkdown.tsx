import type { ComponentProps } from "react";
import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/shared/lib/utils/general-utils";
import { safeAnswerLink } from "./answer-links";

function AnswerLink({ href, children }: ComponentProps<"a">) {
  const to = safeAnswerLink(href);
  if (to === null) return <>{children}</>;
  if (to.startsWith("/")) return <Link href={to}>{children}</Link>;
  return (
    <a href={to} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** A wide table scrolls in its own box, never the page. */
function AnswerTable({ children }: ComponentProps<"table">) {
  return (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  );
}

const COMPONENTS: Components = { a: AnswerLink, table: AnswerTable };

/**
 * An answer's markdown. No images: fetching one could carry what the answer says to someone
 * else's server without a press. HTML in it is shown as text.
 */
export function AnswerMarkdown({ text }: { text: string }) {
  return (
    <div
      className={cn(
        "max-w-none text-sm leading-relaxed break-words text-foreground",
        "[&_p]:my-1.5 [&_strong]:font-semibold [&_strong]:text-foreground",
        "[&_h1]:mt-3 [&_h1]:mb-1.5 [&_h1]:text-base [&_h1]:font-semibold",
        "[&_h2]:mt-3 [&_h2]:mb-1.5 [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:text-foreground",
        "[&_h3]:mt-2.5 [&_h3]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold",
        "[&_a]:text-cyan-300 [&_a]:underline-offset-2 hover:[&_a]:underline",
        "[&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5",
        "[&_pre]:overflow-x-auto [&_code]:rounded [&_code]:bg-foreground/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12px]",
        "[&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_table]:text-[13px]",
        "[&_th]:border-b [&_th]:border-border/60 [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_th]:text-xs [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted-foreground",
        "[&_td]:border-b [&_td]:border-border/30 [&_td]:px-2 [&_td]:py-1.5 [&_td]:align-top [&_td]:tabular-nums",
        "[&_hr]:my-3 [&_hr]:border-border/50"
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={["img"]}
        components={COMPONENTS}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
