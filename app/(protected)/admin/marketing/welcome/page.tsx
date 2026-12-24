import type { Metadata } from "next";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { WelcomeScreen } from "@/features/marketing/components/WelcomeScreen";
import { MARKETING_FROM } from "@/features/marketing/marketing.config";
import { getCampaignOffers } from "@/features/marketing/marketing.data";
import { getWelcomeEmail } from "@/features/marketing/welcome.data";
import { GlassPage } from "@/shared/admin/components/glass";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Welcome email · Marketing · Admin" };

/** Marketing > Campaigns > Welcome email: the one KOS sends by itself to people who sign up. */
export default async function WelcomeEmailPage() {
  const session = await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const [welcome, offers] = await Promise.all([getWelcomeEmail(), getCampaignOffers()]);
  return (
    <GlassPage>
      <WelcomeScreen
        welcome={welcome}
        offers={offers}
        canEditAddress={can(session.user, { settings: ["edit"] })}
        from={MARKETING_FROM}
        myEmail={session.user.email}
        myFirstName={session.user.name?.split(/\s+/)[0] || "there"}
        readAt={new Date()}
      />
    </GlassPage>
  );
}
