"use client";

import { Mail } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createEmailAddressAction, removeEmailAddressAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { CopyButton } from "@/components/ui/copy-button";
import { formatRelative } from "@/lib/time";
import { ARMED_BUTTON, useTapToConfirm } from "./use-tap-to-confirm";
import { RowList } from "@/components/ui/row-list";
import { SettingsRow, SettingsSection } from "@/components/ui/settings-section";

export function EmailInPanel({
  address,
}: {
  address: { email: string; createdAt: number; lastReceivedAt: number | null } | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Which action the transition is running, so only its button shows it.
  const [busy, setBusy] = useState<"create" | "replace" | "remove" | null>(null);
  const tap = useTapToConfirm();
  const [error, setError] = useState<string | null>(null);

  function run(op: "create" | "replace" | "remove", action: () => Promise<void>) {
    setError(null);
    setBusy(op);
    startTransition(async () => {
      try {
        await action();
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    });
  }

  if (!address) {
    return (
      <SettingsSection title="Your address">
        <RowList>
          <SettingsRow
            label="Forwarding address"
            hint="Get a private address to forward emails to."
            control={
              <Button size="sm" disabled={pending} onClick={() => run("create", createEmailAddressAction)}>
                <PendingLabel pending={pending && busy === "create"} icon={Mail} pendingLabel="Getting an address">
                  Get an address
                </PendingLabel>
              </Button>
            }
          >
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </SettingsRow>
        </RowList>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection title="Your address">
      <RowList>
      <SettingsRow>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded border bg-background px-2 py-1.5 font-mono text-xs select-all">
          {address.email}
        </code>
        <CopyButton value={address.email} aria-label="Copy address" />
      </div>
      <p className="text-xs text-muted-foreground">
        Created {formatRelative(address.createdAt)} · last email{" "}
        {address.lastReceivedAt === null ? "never" : formatRelative(address.lastReceivedAt)}
      </p>
      <p className="text-sm text-muted-foreground">
        Anyone with this address can send to it, so keep it to yourself. If it
        gets out, replace it: the old one stops working.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => tap.confirm(() => run("replace", createEmailAddressAction), "replace")}
          className={tap.isArmed("replace") ? ARMED_BUTTON : undefined}
        >
          <PendingLabel pending={pending && busy === "replace"} pendingLabel="Replacing address">
            {tap.isArmed("replace") ? "Confirm replace?" : "Replace address"}
          </PendingLabel>
        </Button>
        <Button
          variant="destructive"
          size="sm"
          disabled={pending}
          onClick={() => tap.confirm(() => run("remove", removeEmailAddressAction), "remove")}
          className={tap.isArmed("remove") ? ARMED_BUTTON : undefined}
        >
          <PendingLabel pending={pending && busy === "remove"} pendingLabel="Turning off">
            {tap.isArmed("remove") ? "Confirm turn off?" : "Turn off"}
          </PendingLabel>
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </SettingsRow>
      </RowList>
    </SettingsSection>
  );
}
