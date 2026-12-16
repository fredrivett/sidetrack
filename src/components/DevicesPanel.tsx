"use client";

import { useState, useTransition } from "react";
import { Laptop } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ARMED_BUTTON, useTapToConfirm } from "./use-tap-to-confirm";
import { removeDeviceAction } from "@/app/actions";
import { RelativeTime } from "./RelativeTime";
import { RowList } from "@/components/ui/row-list";
import { SettingsSection } from "@/components/ui/settings-section";
import { FormError } from "@/components/ui/form-error";

type DeviceRow = {
  id: string;
  name: string;
  appVersion: string | null;
  lastSeenAt: number;
};

/** The user's Mac app installs (Settings → Devices), each removable. */
export function DevicesPanel({ initial }: { initial: DeviceRow[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const tap = useTapToConfirm();
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A second tap removes it. The row holds, dimmed, until the refreshed list
  // no longer has it, or the save fails. Without a device left, the page is
  // gone too, so it goes back to Settings.
  function onRemove(id: string) {
    setError(null);
    setRemoving(id);
    startTransition(async () => {
      try {
        await removeDeviceAction(id);
        if (initial.length === 1) router.replace("/settings");
        else router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setRemoving(null);
        setError(e instanceof Error ? e.message : "Couldn't remove the device.");
      }
    });
  }

  return (
    <SettingsSection>
      {error && <FormError>{error}</FormError>}
      <RowList>
        {initial.map((d) => {
          const busy = removing === d.id;
          return (
            <li
              key={d.id}
              className={cn("flex items-center gap-3 px-4 py-3 transition-opacity", busy && "pointer-events-none opacity-50")}
            >
              <Laptop className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{d.name}</p>
                <p className="text-xs text-muted-foreground">
                  Mac app{d.appVersion ? ` ${d.appVersion}` : ""} · last seen <RelativeTime ts={d.lastSeenAt} />
                </p>
              </div>
              <Button
                variant="destructive"
                size="sm"
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (!busy) tap.confirm(() => onRemove(d.id), d.id);
                }}
                className={tap.isArmed(d.id) ? ARMED_BUTTON : undefined}
              >
                {tap.isArmed(d.id) ? "Confirm?" : "Remove"}
              </Button>
            </li>
          );
        })}
      </RowList>
    </SettingsSection>
  );
}
