import { Phone } from "lucide-react";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A bad, old or replaced answer link (PORTALS 9.11): say so plainly, with KOS's phone. */
export default function AnswerLinkNotFound() {
  return (
    <GlassPage>
      <GlassPanel className="mx-auto w-full max-w-md gap-4 p-6">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This link doesn&apos;t work.
        </h1>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          It may be from an older request, or the charter changed since. The newest text or email
          has the link that works.
        </p>
        <Button asChild className="h-12 w-full gap-2 rounded-full px-6 font-semibold">
          <a href={`tel:${KOS_CONTACT_PHONE.replace(/[^\d+]/g, "")}`}>
            <Phone aria-hidden />
            Call KOS · {KOS_CONTACT_PHONE}
          </a>
        </Button>
      </GlassPanel>
    </GlassPage>
  );
}
