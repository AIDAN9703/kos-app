import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/shared/lib/auth/auth-client";
import { toast } from "@/shared/lib/hooks/use-toast";
import { safeRedirectPath } from "@/features/auth/client/safe-redirect";

type AuthAction<T> = (data: T) => Promise<{
  success: boolean;
  error?: string;
  /** twoFactor: the password was right, and the account's second factor is asked next. */
  data?: { redirectUrl?: string; message?: string; twoFactor?: boolean };
}>;

export function useAuth<T>() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const router = useRouter();
  const { refetch } = useSession();

  /** Signed in: refresh the session for client UI, then go on (same site only). */
  const finish = async (callbackUrl: string, message?: string) => {
    if (message) toast({ title: "Success", description: message });
    await refetch();
    router.push(safeRedirectPath(callbackUrl));
    router.refresh();
  };

  const handleAuth = async (
    data: T,
    action: AuthAction<T>,
    callbackUrl: string = "/",
    successMessage?: string
  ): Promise<{ success: boolean; error?: string; twoFactor?: boolean }> => {
    setIsSubmitting(true);

    try {
      const result = await action(data);

      if (result.success) {
        await finish(
          result.data?.redirectUrl || callbackUrl,
          result.data?.message || successMessage || "Operation successful"
        );
        return { success: true };
      }
      // No session yet: the form asks for the two-factor code (rule 13.2).
      if (result.data?.twoFactor) return { success: false, twoFactor: true };
      // Handle different error scenarios
      if (result.data?.redirectUrl) {
        toast({
          title: "Action Required",
          description: result.data.message || result.error || "Additional action required.",
        });
        router.push(safeRedirectPath(result.data.redirectUrl));
      } else {
        toast({
          title: "Error",
          description: result.error || "An error occurred.",
          variant: "destructive",
        });
      }

      return { success: false, error: result.error };
    } catch {
      toast({
        title: "Something went wrong",
        description: "Please try again later.",
        variant: "destructive",
      });

      return { success: false, error: "Unknown error" };
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    isSubmitting,
    handleAuth,
    finish,
  };
}
