import type { Metadata } from "next";
import { AssistantView } from "@/features/admin/assistant/AssistantView";
import { READ_MARKETING } from "@/features/admin/assistant/assistant-access";
import { QUESTION_MAX } from "@/features/admin/assistant/conversation";
import { greetingAt } from "@/features/admin/assistant/greeting";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { aiReady } from "@/shared/lib/ai/model";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "KOS Agent · Admin" };

export const dynamic = "force-dynamic";

export default async function AdminAssistantPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The KOS Agent reads money: staff who see every trip and the economics (USE_ASSISTANT).
  const [{ user }, { q }] = await Promise.all([
    requirePage(...ADMIN_PAGE_ACCESS.assistant),
    searchParams,
  ]);
  const firstName = user.name?.split(/\s+/)[0];
  const greeting = greetingAt(new Date());
  return (
    <AssistantView
      greeting={firstName ? `${greeting}, ${firstName}` : greeting}
      configured={aiReady()}
      readsMarketing={can(user, READ_MARKETING)}
      question={typeof q === "string" ? q.trim().slice(0, QUESTION_MAX) : ""}
    />
  );
}
