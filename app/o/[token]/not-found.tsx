import { Phone } from "lucide-react";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A bad, old or replaced answer link (PORTALS 9.11): say so plainly, with KOS's phone. */
export default function AnswerLinkNotFound() {
  return (
    <GlassPage width="site">
      {/* A narrow message: a panel with a max width, on the crest's line (as every page's is). */}
      <GlassPanel className="w-full max-w-md">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-title">
            This link doesn&apos;t work
          </h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            It may be from an older request, or the charter changed since. The newest text or email
            has the link that works.
          </p>
        </div>
        <Button asChild size="pill" className="w-full">
          <a href={`tel:${KOS_CONTACT_PHONE.replace(/[^\d+]/g, "")}`}>
            <Phone aria-hidden />
            Call KOS · {KOS_CONTACT_PHONE}
          </a>
        </Button>
      </GlassPanel>
    </GlassPage>
  );
}
