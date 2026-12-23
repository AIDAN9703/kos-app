import Link from "next/link";
import type { WelcomeEmail } from "@/features/marketing/marketing.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { welcomeLine } from "../screen-words";
import { WELCOME_PATH } from "./suite-words";

/** The one email that sends itself, beside the campaigns: whether it's on, and the way to its page. */
export function WelcomePanel({ welcome }: { welcome: WelcomeEmail }) {
  const { onAt, sent, offerProblem } = welcome;
  return (
    <GlassPanel
      title="Welcome email"
      aside={<Badge tone={onAt ? "success" : "neutral"}>{onAt ? "On" : "Off"}</Badge>}
    >
      <p className="text-body">
        Goes out by itself after someone signs up.
        {sent > 0 ? ` ${welcomeLine(welcome)}` : null}
      </p>
      {onAt && offerProblem ? <p className="text-meta font-semibold">{offerProblem}</p> : null}
      <Button asChild variant="glass" size="pill" className="self-start">
        <Link href={WELCOME_PATH}>{onAt ? "Open it" : "Set it up"}</Link>
      </Button>
    </GlassPanel>
  );
}
