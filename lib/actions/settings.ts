"use server";

import { revalidatePath } from "next/cache";
import { setEmailAlertsAs } from "@/lib/settings";
import { requireUser } from "@/lib/permissions";
import type { ActionResult } from "@/lib/types";

/** Turns the signed-in person's own guest alert emails on or off. */
export async function setEmailAlerts(enabled: boolean): Promise<ActionResult> {
  const result = await setEmailAlertsAs(await requireUser(), enabled);
  revalidatePath("/settings");
  return result;
}
