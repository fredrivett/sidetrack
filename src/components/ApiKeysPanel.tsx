"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { ARMED_BUTTON, ARMED_MENU_ITEM, useTapToConfirm } from "./use-tap-to-confirm";
import { createApiKeyAction, revokeApiKeyAction } from "@/app/actions";
import { RelativeTime } from "./RelativeTime";
import { EmptyState } from "@/components/ui/empty-state";
import { RowList } from "@/components/ui/row-list";
import { SettingsRow, SettingsSection } from "@/components/ui/settings-section";

type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date | number;
  lastUsedAt: Date | number | null;
};

/** A Date or epoch ms as epoch ms, for RelativeTime. */
function ms(d: Date | number | null): number | null {
  return d instanceof Date ? d.getTime() : d;
}

export function ApiKeysPanel({ initial }: { initial: KeyRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Which action the transition is running, so only its button shows it:
  // "create", or the id of the key being revoked.
  const [busy, setBusy] = useState<string | null>(null);
  const tap = useTapToConfirm();
  const [name, setName] = useState("");
  const [justCreated, setJustCreated] = useState<{
    plaintext: string;
    name: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  function onCreate(formData: FormData) {
    const raw = String(formData.get("name") ?? "").trim();
    if (!raw) {
      setError("Name required.");
      return;
    }
    setError(null);
    setBusy("create");
    startTransition(async () => {
      try {
        const { plaintext } = await createApiKeyAction(raw);
        setJustCreated({ plaintext, name: raw });
        setName("");
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(e instanceof Error ? e.message : "Failed to create key.");
      }
    });
  }

  // A second tap revokes: any client using the key stops working.
  function onRevoke(id: string) {
    setRevokeError(null);
    setBusy(id);
    startTransition(async () => {
      try {
        await revokeApiKeyAction(id);
        router.refresh();
      } catch (e) {
        unstable_rethrow(e);
        setRevokeError(
          e instanceof Error ? e.message : "Failed to revoke key.",
        );
      }
    });
  }

  return (
    <div className="space-y-8">
      <SettingsSection title="Create a new key">
        <RowList>
        <SettingsRow>
        <form
          action={onCreate}
          className="flex gap-2"
        >
          <Input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. claude.ai connector"
            className="flex-1"
            autoComplete="off"
          />
          <Button type="submit" size="sm" className="h-8" disabled={pending || !name.trim()}>
            <PendingLabel pending={pending && busy === "create"} icon={Plus} pendingLabel="Creating">
              Create
            </PendingLabel>
          </Button>
        </form>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </SettingsRow>
        </RowList>
      </SettingsSection>

      {justCreated && (
        <section className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40 p-3 space-y-2">
          <p className="text-sm font-medium">
            Copy your key now — it won&apos;t be shown again.
          </p>
          <p className="text-xs text-muted-foreground">
            Key for <span className="font-mono">{justCreated.name}</span>:
          </p>
          <code className="block break-all rounded bg-background border px-2 py-1.5 text-xs font-mono select-all">
            {justCreated.plaintext}
          </code>
          <CopyButton value={justCreated.plaintext}>Copy</CopyButton>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setJustCreated(null)}
          >
            I&apos;ve copied it
          </Button>
        </section>
      )}

      <SettingsSection title="Existing keys" count={initial.length}>
        {revokeError && (
          <p role="alert" className="text-sm text-destructive">{revokeError}</p>
        )}
        {initial.length === 0 ? (
          <EmptyState>No keys yet.</EmptyState>
        ) : (
          <RowList>
            {initial.map((k) => (
              // Right-click revokes too, asking first as the button does.
              <ContextMenu
                key={k.id}
                onOpenChange={(open, details) => {
                  if (open && pending) return details.cancel();
                  if (!open && tap.isArmed(k.id)) tap.reset();
                }}
              >
              <ContextMenuTrigger
                render={<li />}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{k.name}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{k.prefix}…</span> · created <RelativeTime ts={ms(k.createdAt)} /> · last used{" "}
                    <RelativeTime ts={ms(k.lastUsedAt)} />
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => tap.confirm(() => onRevoke(k.id), k.id)}
                  disabled={pending}
                  className={tap.isArmed(k.id) ? ARMED_BUTTON : undefined}
                >
                  <PendingLabel pending={pending && busy === k.id} pendingLabel="Revoking">
                    {tap.isArmed(k.id) ? "Confirm?" : "Revoke"}
                  </PendingLabel>
                </Button>
              </ContextMenuTrigger>
              <ContextMenuContent className="w-44">
                <ContextMenuItem
                  variant="destructive"
                  closeOnClick={tap.isArmed(k.id)}
                  onClick={() => tap.confirm(() => onRevoke(k.id), k.id)}
                  className={tap.isArmed(k.id) ? ARMED_MENU_ITEM : undefined}
                >
                  <Trash2 />
                  {tap.isArmed(k.id) ? "Confirm revoke?" : "Revoke key"}
                </ContextMenuItem>
              </ContextMenuContent>
              </ContextMenu>
            ))}
          </RowList>
        )}
      </SettingsSection>
    </div>
  );
}
