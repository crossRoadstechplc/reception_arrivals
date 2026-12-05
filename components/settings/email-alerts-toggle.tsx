"use client";

import { useState, useTransition } from "react";
import { setEmailAlerts } from "@/lib/actions/settings";
import { Alert } from "@/components/ui";
import { MailIcon } from "@/components/icons";

/** The person's own switch for guest alert emails. */
export function EmailAlertsToggle({ enabled, email }: { enabled: boolean; email: string | null }) {
  const [on, setOn] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle() {
    const next = !on;
    setError(null);
    setOn(next);
    startTransition(async () => {
      const result = await setEmailAlerts(next);
      if (!result.ok) {
        setOn(!next);
        setError(result.error);
      }
    });
  }

  return (
    <div>
      <section className="card flex items-center gap-3 px-4 py-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-panel-2 text-muted">
          <MailIcon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="email-alerts-title" className="text-[15px] font-semibold">
            Email alerts
          </h2>
          <p className="text-sm text-muted">
            {on
              ? `Guest arrivals and visit invites are also emailed to ${email ?? "you"}.`
              : "Off. You won’t get emails about your guests."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="email-alerts-title"
          disabled={pending}
          onClick={toggle}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${on ? "bg-signal" : "bg-line-strong"}`}
        >
          <span className={`absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
        </button>
      </section>
      {error ? (
        <div className="mt-2">
          <Alert onClose={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}
    </div>
  );
}
