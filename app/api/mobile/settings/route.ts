import { NextResponse } from "next/server";
import { z } from "zod";
import { withMobileUser } from "@/lib/mobile-auth";
import { setEmailAlertsAs } from "@/lib/settings";

const schema = z.object({ emailAlerts: z.boolean() });

/** The signed-in person's own settings. Only email alerts for now. */
export async function POST(request: Request) {
  return withMobileUser(request, async (user) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Choose on or off." }, { status: 400 });
    const result = await setEmailAlertsAs(user, parsed.data.emailAlerts);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  });
}
