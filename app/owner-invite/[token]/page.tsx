import Link from "next/link";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { isPlaceholderEmail } from "@/shared/lib/utils/people-display";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { previewOwnerInvite } from "@/features/owner-accounts/owner-accounts.data";
import { OWNER_ROLE_LABELS } from "@/features/owner-accounts/owner-accounts.constants";
import {
  InviteJoin,
  InviteSignIn,
  InviteWrongPerson,
} from "@/features/owner-accounts/components/InviteAccept";

type Param = string | string[] | undefined;

/**
 * Where an owner invite email lands. Anyone with the link sees who invited
 * them to what, and the invited email partly hidden. Signed out, every way
 * in, each coming back here with ?join=1; signed in with the invited email,
 * Join (straight away with ?join=1); signed in as someone else, who they are
 * and "Not you? Sign out". In the owner theme, with no eyebrow label
 * (PORTALS 4.4).
 */
export default async function OwnerInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ join?: Param }>;
}) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const [invite, session] = await Promise.all([previewOwnerInvite(token), getSession()]);
  const backFromSignIn = parseStringParam(query.join) === "1";

  return (
    <GlassPage width="site">
      {/* A narrow message: a panel with a max width, on the crest's line, like the answer link's. */}
      <GlassPanel className="w-full max-w-md">
        {!invite ? (
          <Message title="This invite link isn't valid">
            It may have been cancelled, or the link was cut off. Ask whoever invited you to send a
            new one.
          </Message>
        ) : invite.state === "ACCEPTED" ? (
          <Message title="This invite has been used">
            If it was yours,{" "}
            <Link
              href="/owner"
              className="font-semibold text-foreground underline underline-offset-4"
            >
              open the owner portal
            </Link>
            .
          </Message>
        ) : invite.state === "EXPIRED" ? (
          <Message title="This invite has expired">
            Ask {invite.invitedBy ?? "KOS"} to send a new one.
          </Message>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-balance text-title">
                Join {invite.accountName} on KOS Yachts
              </h1>
              <p className="text-[15px] leading-relaxed text-muted-foreground">
                {invite.invitedBy ? `${invite.invitedBy} invited you` : "You're invited"} as{" "}
                {invite.role === "OWNER" ? "an Owner" : "a Manager"}.{" "}
                {OWNER_ROLE_LABELS[invite.role].description} The invite is for{" "}
                <span className="font-semibold text-foreground">{invite.maskedEmail}</span>.
              </p>
            </div>
            {!session ? (
              <InviteSignIn token={token} maskedEmail={invite.maskedEmail} />
            ) : invite.forViewer ? (
              <InviteJoin token={token} accountName={invite.accountName} auto={backFromSignIn} />
            ) : (
              <InviteWrongPerson
                signedInAs={
                  isPlaceholderEmail(session.user.email)
                    ? formatPhoneNumberForDisplay(session.user.phoneNumber) || "another login"
                    : session.user.email
                }
              />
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
      <h1 className="text-2xl font-semibold tracking-tight text-title">{title}</h1>
      <p className="text-[15px] leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}
