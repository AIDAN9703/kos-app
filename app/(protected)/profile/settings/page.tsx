import { redirect } from "next/navigation";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { SignOutButton } from "@/features/auth/components/SignOutButton";
import { updateAccountDetails } from "@/features/profile/actions/account.actions";
import { BillingPortalButton } from "@/features/profile/components/BillingPortalButton";
import { Chip } from "@/features/profile/components/Chip";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { EmailChangeField } from "@/features/profile/components/settings/EmailChangeField";
import { EditableField } from "@/shared/components/EditableField";
import { cn } from "@/shared/lib/utils/general-utils";
import { NotificationPreferencesForm } from "@/features/profile/components/settings/NotificationPreferencesForm";
import { PasswordSection } from "@/features/profile/components/settings/PasswordSection";
import { ProfilePhotoField } from "@/features/profile/components/settings/ProfilePhotoField";
import { SettingsSection } from "@/features/profile/components/settings/SettingsSection";
import { surface } from "@/features/profile/components/surface";
import {
  GoogleConnection,
  SignedInDevices,
  VerifyEmailButton,
} from "@/features/profile/components/settings/SignInMethods";
import {
  getMyAccount,
  getMyContactPreferences,
  getMySignIn,
} from "@/features/profile/profile.data";

export default async function AccountSettingsPage({
  searchParams,
}: {
  /** confirm=code: an old email link (confirm, or the old email change's), which now opens the code step. */
  searchParams: Promise<{ confirm?: string }>;
}) {
  await requireSessionFor("/profile/settings");
  // The account, how this person can sign in, and where they're signed in.
  const [account, { hasPassword, googleAccountId, deviceCount }, contact, { confirm }] =
    await Promise.all([getMyAccount(), getMySignIn(), getMyContactPreferences(), searchParams]);
  if (!account) redirect("/sign-in");

  return (
    <div>
      <PageHeader
        title="Account settings"
        description="Your details, how we reach you, and how you sign in."
      />

      <div className="mt-8 space-y-5">
        <SettingsSection
          id="photo"
          title="Profile photo"
          description="Shown on your profile and to the crew."
        >
          <div className="py-4">
            <ProfilePhotoField imageUrl={account.profileImage} />
          </div>
        </SettingsSection>

        <SettingsSection
          id="personal"
          title="Personal information"
          description="How we address you and reach you about trips."
        >
          <EditableField
            label="Name"
            fields={[
              { key: "firstName", label: "First name", required: true, half: true },
              { key: "lastName", label: "Last name", required: true, half: true },
            ]}
            values={{ firstName: account.firstName, lastName: account.lastName }}
            displayValue={[account.firstName, account.lastName].filter(Boolean).join(" ") || null}
            onSave={updateAccountDetails}
          />
          {/* Changed with codes typed here (the current address's first, when it's confirmed), never a link. */}
          <EmailChangeField
            email={account.email}
            verified={account.emailVerified}
            aside={
              account.emailVerified ? (
                <Chip tone="success">Verified</Chip>
              ) : (
                <VerifyEmailButton email={account.email} startOpen={confirm === "code"} />
              )
            }
          />
          <EditableField
            label="Phone"
            fields={[
              {
                key: "phoneNumber",
                label: "Phone number",
                type: "tel",
                placeholder: "(305) 555-0123",
              },
            ]}
            values={{ phoneNumber: account.phoneNumber }}
            description="Your captain uses this on the day of the trip."
            aside={
              account.phoneNumber && account.phoneVerified ? (
                <Chip tone="success">Verified</Chip>
              ) : null
            }
            onSave={updateAccountDetails}
          />
          <EditableField
            label="Home city"
            fields={[{ key: "city", label: "City" }]}
            values={{ city: account.city }}
            onSave={updateAccountDetails}
          />
          <EditableField
            label="About you"
            fields={[
              {
                key: "bio",
                label: "Bio",
                type: "textarea",
                placeholder:
                  "Anything the crew should know: occasions, favourite spots, how you like to spend a day on the water.",
              },
            ]}
            values={{ bio: account.bio }}
            onSave={updateAccountDetails}
          />
        </SettingsSection>

        <SettingsSection
          id="notifications"
          title="Notifications"
          description="Choose how much you hear from us, and where."
        >
          <NotificationPreferencesForm initial={contact} />
        </SettingsSection>

        <SettingsSection
          id="security"
          title="Sign-in and security"
          description="The ways you can sign in, and where you're signed in."
        >
          <PasswordSection hasPassword={hasPassword} />
          <GoogleConnection googleAccountId={googleAccountId} canDisconnect={hasPassword} />
          <SignedInDevices count={deviceCount} />
        </SettingsSection>

        <SettingsSection
          id="payments"
          title="Payments"
          description="Saved cards for card payments, handled by Stripe. Every receipt is also emailed to you."
        >
          <div className="py-4">
            <BillingPortalButton />
          </div>
        </SettingsSection>

        <section
          className={cn(
            surface,
            "flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
          )}
        >
          <div>
            <h2 className="text-lg font-semibold text-primary">Sign out</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              Sign back in any time with a code by email.
            </p>
          </div>
          <SignOutButton />
        </section>
      </div>
    </div>
  );
}
