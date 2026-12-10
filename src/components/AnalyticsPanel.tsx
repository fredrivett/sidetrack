"use client";

import Link from "next/link";
import posthog from "posthog-js";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

// PostHog doesn't announce a change of mind, so the panel does, and the
// storage event brings one made in another tab (PostHog keeps it in localStorage).
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
const readOn = () => (posthog.__loaded ? !posthog.has_opted_out_capturing() : null);

/**
 * Turns PostHog's analytics and session replays off or on in this browser,
 * as the privacy policy says. PostHog keeps the choice itself, across
 * reloads and sign-outs. Shows nothing on an instance without PostHog, which
 * records nothing to turn off.
 */
export function AnalyticsPanel({ showPolicy }: { showPolicy: boolean }) {
  // null on the server, and without PostHog.
  const on = useSyncExternalStore(subscribe, readOn, () => null);
  if (on === null) return null;

  const toggle = () => {
    if (on) posthog.opt_out_capturing();
    else posthog.opt_in_capturing();
    for (const listener of listeners) listener();
  };

  return (
    <section
      id="usage-analytics"
      aria-labelledby="usage-analytics-heading"
      className="space-y-3 rounded-lg border border-border p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="usage-analytics-heading" className="text-sm font-medium">
          Usage analytics
        </h2>
        <span className="text-xs text-muted-foreground">{on ? "On in this browser" : "Off in this browser"}</span>
      </div>
      <p className="text-sm text-muted-foreground">
        Which pages you open and what you click, and replays with your text hidden, so we can see what&apos;s
        confusing or broken.
        {showPolicy && (
          <>
            {" "}
            <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
              Privacy policy
            </Link>
          </>
        )}
      </p>
      <Button variant="outline" size="sm" onClick={toggle}>
        {on ? "Turn off" : "Turn on"}
      </Button>
    </section>
  );
}
