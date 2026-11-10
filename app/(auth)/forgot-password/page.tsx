import ForgotPasswordForm from "@/features/auth/components/ForgotPasswordForm";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";

export const metadata = { title: "Forgot password" };

type Param = string | string[] | undefined;

/** ?callbackUrl= is the page the link brings them back to once the password is chosen (an owner invite). */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: Param }>;
}) {
  const { callbackUrl } = await searchParams;
  return <ForgotPasswordForm callbackUrl={parseStringParam(callbackUrl)} />;
}
