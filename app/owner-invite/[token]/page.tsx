import Link from "next/link";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { previewOwnerInvite } from "@/features/owner-accounts/owner-accounts.data";
import { OWNER_ROLE_LABELS } from "@/features/owner-accounts/owner-accounts.constants";
import { InviteJoin, InviteSignIn } from "@/features/owner-accounts/components/InviteAccept";

/**
 * Where an owner invite email lands. Anyone with the link sees who invited
 * them to what; joining needs a login with the invited email. Glass, with no
 * eyebrow label (PORTALS 4.4).
 */
export default async function OwnerInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite, session] = await Promise.all([previewOwnerInvite(token), getSession()]);

  return (
    <GlassPage compact>
      <GlassPanel className="mx-auto w-full max-w-xl gap-4 p-6 sm:p-8">
        {!invite ? (
          <Message title="This invite link isn't valid">
            It may have been cancelled, or the link was cut off. Ask whoever invited you to send a new one.
          </Message>
        ) : invite.state === "ACCEPTED" ? (
          <Message title="This invite has been used">
            If it was yours,{" "}
            <Link href="/owner" className="font-semibold text-foreground underline underline-offset-4">
              open the owner portal
            </Link>
            .
          </Message>
        ) : invite.state === "EXPIRED" ? (
          <Message title="This invite has expired">Ask {invite.invitedBy ?? "KOS"} to send a new one.</Message>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-balance text-foreground">
                Join {invite.accountName} on KOS Yachts
              </h1>
              <p className="text-[15px] leading-7 text-muted-foreground">
                {invite.invitedBy ? `${invite.invitedBy} invited you` : "You're invited"} as{" "}
                {invite.role === "OWNER" ? "an Owner" : "a Manager"}. {OWNER_ROLE_LABELS[invite.role].description}{" "}
                The invite is for <span className="font-semibold text-foreground">{invite.maskedEmail}</span>.
              </p>
            </div>
            {session ? (
              <InviteJoin token={token} accountName={invite.accountName} />
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">
                  Create an account (or sign in) with that email, and you&apos;ll come right back here.
                </p>
                <InviteSignIn token={token} />
              </div>
            )}
          </>
        )}
      </GlassPanel>
    </GlassPage>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
      <p className="text-[15px] leading-7 text-muted-foreground">{children}</p>
    </div>
  );
}
