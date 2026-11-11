import { isProductionDeployment } from "@/shared/lib/config";

/**
 * The switches the messaging safety rules read (deliver.ts), read on every
 * send so a test or a redeploy changes them without a restart.
 * "Production" is the production deployment (isProductionDeployment), the
 * same rule as the Stripe keys.
 */
export function messagingEnv(): {
  production: boolean;
  allowRealEmail: boolean;
  allowRealSms: boolean;
  adminAlertEmail: string | null;
} {
  return {
    production: isProductionDeployment(),
    allowRealEmail: process.env.ALLOW_REAL_EMAIL === "1",
    allowRealSms: process.env.ALLOW_REAL_SMS === "1",
    adminAlertEmail: process.env.ADMIN_ALERT_EMAIL?.trim() || null,
  };
}
