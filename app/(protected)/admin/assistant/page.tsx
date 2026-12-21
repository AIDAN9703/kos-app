import type { Metadata } from "next";
import { AssistantView } from "@/features/admin/assistant/AssistantView";
import { requirePage } from "@/shared/lib/utils/auth-utils";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";

export const metadata: Metadata = { title: "Assistant · Admin" };

export const dynamic = "force-dynamic";

/** The longest question search passes in (?q=, from "Ask KOS"). */
const MAX_QUESTION = 2000;

export default async function AdminAssistantPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // KOS Command reads money: staff who see every trip and the economics (USE_ASSISTANT).
  const [session, { q }] = await Promise.all([
    requirePage(...ADMIN_PAGE_ACCESS.assistant),
    searchParams,
  ]);
  const firstName = session.user.name?.split(/\s+/)[0] ?? null;
  const question = typeof q === "string" ? q.trim().slice(0, MAX_QUESTION) : "";
  return (
    <AssistantView
      firstName={firstName}
      configured={Boolean(process.env.ANTHROPIC_API_KEY)}
      question={question}
    />
  );
}
