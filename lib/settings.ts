import { db } from "@/lib/db";
import type { AppUser } from "@/lib/permissions";
import type { ActionResult } from "@/lib/types";

/**
 * Personal settings, shared by the website and the mobile app's API.
 * Each person only ever changes their own.
 */
export async function setEmailAlertsAs(user: AppUser, enabled: boolean): Promise<ActionResult> {
  if (typeof enabled !== "boolean") return { ok: false, error: "Choose on or off." };
  await db.user.update({ where: { id: user.id }, data: { emailAlerts: enabled } });
  return { ok: true, notice: enabled ? "Email alerts are on" : "Email alerts are off" };
}
