import Link from "next/link";
import type { WelcomeEmail } from "@/features/marketing/marketing.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { welcomeLine } from "../screen-words";
import { WELCOME_PATH } from "./suite-words";

/** The one automated email, beside the campaigns: whether it's on, and the way to its page. */
export function WelcomePanel({ welcome }: { welcome: WelcomeEmail }) {
  const { onAt, sent, offerProblem } = welcome;
  return (
    <GlassPanel
      title="Welcome email"
      aside={<Badge tone={onAt ? "success" : "neutral"}>{onAt ? "On" : "Off"}</Badge>}
      className="h-full"
    >
      <div className="text-sm">
        <p>Sent automatically to new subscribers.</p>
        {sent > 0 ? <p className="mt-1 text-muted-foreground">{welcomeLine(welcome)}</p> : null}
        {onAt && offerProblem ? (
          <p className="mt-1 font-semibold text-warning">{offerProblem}</p>
        ) : null}
      </div>
      <Button asChild variant="glass" size="pill-sm" className="mt-auto self-start">
        <Link href={WELCOME_PATH}>{onAt ? "Edit" : "Set up"}</Link>
      </Button>
    </GlassPanel>
  );
}
