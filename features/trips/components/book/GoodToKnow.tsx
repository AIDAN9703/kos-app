import { Anchor, CalendarCheck, HandCoins, ShieldCheck, type LucideIcon } from "lucide-react";

function Note({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <li className="flex gap-4">
      <Icon className="mt-0.5 size-6 shrink-0 text-foreground" strokeWidth={1.5} aria-hidden />
      <div>
        <p className="text-body font-semibold text-foreground">{title}</p>
        <p className="text-meta text-muted-foreground">{body}</p>
      </div>
    </li>
  );
}

/** What a guest should know before booking, under the price card. */
export function GoodToKnow({ instant }: { instant: boolean }) {
  return (
    <section>
      <h2 className="mb-5 text-heading font-semibold text-foreground">Good to know</h2>
      <ul className="space-y-4">
        <Note
          icon={Anchor}
          title="Captain and crew selection included"
          body="Before you board, we send a list of licensed captains and crew for your charter."
        />
        <Note
          icon={HandCoins}
          title="Gratuity isn't included"
          body="10–20% is usual, given to the crew directly after the trip."
        />
        {instant ? (
          <Note
            icon={ShieldCheck}
            title="Secure payment"
            body="You pay on Stripe's page, and your time is held while you do."
          />
        ) : (
          <Note
            icon={CalendarCheck}
            title="No payment now"
            body="We check the date with the owner, then email you the link to pay."
          />
        )}
      </ul>
    </section>
  );
}
