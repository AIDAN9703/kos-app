import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { getAutomatedEmail } from "@/features/settings/automated-emails.data";
import { AutomatedEmailPreview } from "@/features/settings/components/AutomatedEmailPreview";
import { AUTOMATED_EMAILS_HREF } from "@/features/settings/components/AutomatedEmailsList";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Automated email · Settings · Admin" };

/** One automated email with sample details, as it lands in an inbox. */
export default async function AutomatedEmailPage({
  params,
}: {
  params: Promise<{ email: string }>;
}) {
  const { user } = await requirePage(...ADMIN_PAGE_ACCESS.settings);
  const { email: slug } = await params;
  const email = await getAutomatedEmail(slug);
  if (!email) notFound();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader
          back={AUTOMATED_EMAILS_HREF}
          title={email.title}
          meta={`${email.to} · ${email.sent}`}
        />
        <p className="mb-5 text-[13px] leading-5 text-muted-foreground">
          Shown with sample details. Links in a test email don&apos;t open a real trip.
        </p>
        <AutomatedEmailPreview
          slug={slug}
          from={email.from}
          subject={email.subject}
          previewText={email.previewText}
          html={email.html}
          myEmail={user.email}
        />
      </SectionFrame>
    </GlassPage>
  );
}
