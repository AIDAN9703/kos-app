import { redirect } from "next/navigation";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { SignOutButton } from "@/features/auth/components/SignOutButton";
import {
  requestEmailChange,
  updateAccountDetails,
} from "@/features/profile/actions/account.actions";
import { BillingPortalButton } from "@/features/profile/components/BillingPortalButton";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { EditableField } from "@/shared/components/EditableField";
import { NotificationPreferencesForm } from "@/features/profile/components/settings/NotificationPreferencesForm";
import { PasswordSection } from "@/features/profile/components/settings/PasswordSection";
import { ProfilePhotoField } from "@/features/profile/components/settings/ProfilePhotoField";
import { SettingsSection } from "@/features/profile/components/settings/SettingsSection";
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
  /** verified=1: back from the email change's link. confirm=code: an old "Confirm my email" link, which now opens the code step. */
  searchParams: Promise<{ verified?: string; confirm?: string }>;
}) {
  await requireSessionFor("/profile/settings");
  // The account, how this person can sign in, and where they're signed in.
  const [account, { hasPassword, googleAccountId, deviceCount }, contact, { verified, confirm }] =
    await Promise.all([getMyAccount(), getMySignIn(), getMyContactPreferences(), searchParams]);
  if (!account) redirect("/sign-in");

  return (
    <div>
      <PageHeader
        title="Account settings"
        description="Your details, how we reach you, and how you sign in."
      />

      <div className="mt-8">
        <SettingsSection
          id="photo"
          title="Profile photo"
          description="Shown on your profile and to the crew."
        >
          <ProfilePhotoField imageUrl={account.profileImage} />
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
          <EditableField
            label="Email"
            fields={[{ key: "email", label: "Email address", type: "email", required: true }]}
            values={{ email: account.email }}
            description="Your trips, links to pay and receipts go here. A new address is confirmed by email before it's used."
            aside={
              account.emailVerified ? (
                <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">
                  {verified ? "Verified just now" : "Verified"}
                </span>
              ) : (
                <VerifyEmailButton email={account.email} startOpen={confirm === "code"} />
              )
            }
            onSave={requestEmailChange}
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
                <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">
                  Verified
                </span>
              ) : null
            }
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
                  "Anything the crew should know — occasions, favourite spots, how you like to spend a day on the water.",
              },
            ]}
            values={{ bio: account.bio }}
            onSave={updateAccountDetails}
          />
        </SettingsSection>

        <SettingsSection id="address" title="Address" description="Used on invoices and receipts.">
          <EditableField
            label="Home address"
            fields={[
              { key: "address", label: "Street address" },
              { key: "city", label: "City", half: true },
              { key: "state", label: "State / region", half: true },
              { key: "postalCode", label: "Postal code", half: true },
              { key: "country", label: "Country", half: true },
            ]}
            values={{
              address: account.address,
              city: account.city,
              state: account.state,
              postalCode: account.postalCode,
              country: account.country,
            }}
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
          title="Login & security"
          description="The ways you can sign in, and where you're signed in."
        >
          <PasswordSection hasPassword={hasPassword} />
          <GoogleConnection googleAccountId={googleAccountId} canDisconnect={hasPassword} />
          <SignedInDevices count={deviceCount} />
        </SettingsSection>

        <SettingsSection
          id="payments"
          title="Payments"
          description="Card payments and saved cards, handled securely by Stripe. Every receipt is also emailed to you."
        >
          <div className="border-b border-gray-200 py-4">
            <BillingPortalButton />
          </div>
        </SettingsSection>

        <section className="flex flex-col gap-4 border-t border-gray-200 py-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-primary">Sign out</h2>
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
