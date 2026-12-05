import type { Metadata } from "next";
import { AppHeader } from "@/components/app-header";
import { PushPrompt } from "@/components/push-prompt";
import { EmailAlertsToggle } from "@/components/settings/email-alerts-toggle";
import { requireRoles } from "@/lib/permissions";
import { navItems } from "@/lib/roles";

export const metadata: Metadata = { title: "Settings" };

/** Personal settings: how this person hears about their guests. */
export default async function SettingsPage() {
  const user = await requireRoles(["FLOOR_STAFF", "SUPER_ADMIN"]);

  return (
    <main className="min-h-dvh bg-paper">
      <AppHeader user={user} items={navItems(user.role, "settings")} />
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-3 py-6 md:px-5">
        <div>
          <p className="text-xs font-bold tracking-[0.14em] text-signal uppercase">Settings</p>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-muted">How you hear about your guests when reception checks them in.</p>
        </div>
        <EmailAlertsToggle enabled={user.emailAlerts} email={user.email} />
        <section className="card flex flex-col gap-2 px-4 py-3">
          <h2 className="text-[15px] font-semibold">Browser alerts</h2>
          <p className="text-sm text-muted">A notification on this device when your guest arrives.</p>
          <PushPrompt />
        </section>
      </div>
    </main>
  );
}
