"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { disconnectOAuthAppAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import type { OAuthApp } from "@/core/oauth-apps";
import { RelativeTime } from "./RelativeTime";
import { ARMED_BUTTON, useTapToConfirm } from "./use-tap-to-confirm";

/** A URL's host, which is where an app's request came from. */
function hostOf(value: string): string {
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}

/**
 * The apps someone connected by signing in and pressing Allow, such as
 * claude.ai, each with Disconnect. Disconnecting holds its row until it's
 * done; the app then stops working at once and has to ask again.
 */
export function ConnectedApps({ apps }: { apps: OAuthApp[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tap = useTapToConfirm();

  if (apps.length === 0) return null;

  function onDisconnect(clientId: string) {
    setError(null);
    setBusy(clientId);
    startTransition(async () => {
      try {
        await disconnectOAuthAppAction(clientId);
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError("Couldn't disconnect it. Please try again.");
      }
    });
  }

  return (
    <section aria-labelledby="connected-apps" className="space-y-2">
      <h2 id="connected-apps" className="text-sm font-medium">
        Connected apps
      </h2>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="divide-y divide-border rounded-lg border">
        {apps.map((app) => (
          <li
            key={app.clientId}
            aria-busy={(pending && busy === app.clientId) || undefined}
            className="flex items-center justify-between gap-3 p-3 transition-opacity aria-busy:opacity-60"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{app.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {hostOf(app.clientId)} · connected <RelativeTime ts={app.connectedAt.getTime()} />
              </p>
            </div>
            {/* aria-disabled while saving, not disabled, so focus stays put. */}
            <Button
              variant="destructive"
              size="sm"
              aria-disabled={pending || undefined}
              onClick={() => !pending && tap.confirm(() => onDisconnect(app.clientId), app.clientId)}
              className={tap.isArmed(app.clientId) ? ARMED_BUTTON : "aria-disabled:opacity-50"}
            >
              <PendingLabel pending={pending && busy === app.clientId} pendingLabel="Disconnecting">
                {tap.isArmed(app.clientId) ? "Confirm?" : "Disconnect"}
              </PendingLabel>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
