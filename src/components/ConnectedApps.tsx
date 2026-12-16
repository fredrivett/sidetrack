"use client";

import { useState, useTransition } from "react";
import { KeyRound, Plug } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { disconnectOAuthAppAction, revokeApiKeyAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import type { OAuthApp } from "@/core/oauth-apps";
import { ClaudeCodeMark, ClaudeMark, CursorMark, OpenAIMark } from "./AppMarks";
import { ActivitySparkline } from "./ActivitySparkline";
import { RelativeTime } from "./RelativeTime";
import { ARMED_BUTTON, useTapToConfirm } from "./use-tap-to-confirm";
import { FormError } from "@/components/ui/form-error";

/**
 * A key that acts as the person: one made for an app (api-keys.ts KEY_APPS),
 * or one they named themselves under Custom (or, before that, on the old API
 * keys page), which has no app.
 */
export type AppKey = {
  id: string;
  name: string;
  app: string | null;
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
};

/** A URL's host, which is where an app's request came from. */
function hostOf(value: string): string {
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}

const MARK = "size-5";

/**
 * The app's mark, as the picker above shows it: ours for the apps it knows,
 * else a plug. Never the icon an app sent: loading it would tell its host
 * who opened this page.
 */
function AppMark({ name }: { name: string }) {
  if (name === "Claude Code") return <ClaudeCodeMark className={MARK} />;
  if (name === "Cursor") return <CursorMark className={MARK} />;
  if (/claude/i.test(name)) return <ClaudeMark className={MARK} />;
  if (/chatgpt|openai/i.test(name)) return <OpenAIMark className={MARK} />;
  return <Plug className={`${MARK} text-muted-foreground`} />;
}

/**
 * The app's mark on a tile, at the head of its row here and of its agent's
 * (AgentsPanel). A key someone named themselves (`name` null) gets a plain
 * key: its name says nothing sure about the app, so no mark is guessed.
 */
export function AppTile({ name }: { name: string | null }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-background">
      {name === null ? <KeyRound className={`${MARK} text-muted-foreground`} /> : <AppMark name={name} />}
    </span>
  );
}

/**
 * The apps someone connected, as rows of Settings → Agents' list: those that
 * signed in and were allowed, such as claude.ai (one per app, named by the
 * app), and those given a key made here, such as Claude Code or one named
 * under Custom (one per key).
 * Each acts as the person, so it has no lists of its own, only a way to cut
 * it off, which holds its row until it's done; it then stops working at once.
 */
export function ConnectedApps({
  apps,
  keys,
  activity,
}: {
  apps: OAuthApp[];
  keys: AppKey[];
  /** Changes per day, by OAuth client or key id (agentActivity). */
  activity: Record<string, number[]>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tap = useTapToConfirm();

  function cutOff(id: string, run: () => Promise<unknown>, fallback: string) {
    setError(null);
    setBusy(id);
    startTransition(async () => {
      try {
        await run();
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(fallback);
      }
    });
  }

  const rows = [
    ...apps.map((app) => ({
      id: app.clientId,
      name: app.name,
      mark: app.name as string | null,
      detail: (
        <>
          Signed in from {hostOf(app.clientId)} · <RelativeTime ts={app.connectedAt.getTime()} />
        </>
      ),
      // claude.ai and ChatGPT can switch to an agent of their own, on Add an agent.
      change: app.app,
      action: "Disconnect",
      run: () => disconnectOAuthAppAction(app.clientId),
      fallback: "Couldn't disconnect it. Please try again.",
    })),
    ...keys.map((k) => ({
      id: k.id,
      name: k.app ?? k.name,
      mark: k.app,
      detail: (
        <>
          Key <span className="font-mono">{k.prefix}…</span> · last used <RelativeTime ts={k.lastUsedAt} />
        </>
      ),
      change: null,
      action: "Revoke key",
      run: () => revokeApiKeyAction(k.id),
      fallback: "Couldn't revoke the key. Please try again.",
    })),
  ];

  return (
    <>
      {error && (
        <li className="px-4 py-2">
          <FormError>{error}</FormError>
        </li>
      )}
      {rows.map((row) => (
        <li
          key={row.id}
          aria-label={row.name}
          aria-busy={(pending && busy === row.id) || undefined}
          className="flex items-center gap-3 px-4 py-3 transition-opacity aria-busy:opacity-60"
        >
          <AppTile name={row.mark} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{row.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {row.detail} · acts as you
              {row.change && (
                <>
                  {" · "}
                  <Link
                    href={`?app=${encodeURIComponent(row.change)}#add-agent`}
                    // A fresh `at` each click, so a second one still reopens its tile (ConnectClients).
                    onClick={(e) => {
                      // A modified or middle click opens a new tab, as links do.
                      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      const app = encodeURIComponent(row.change ?? "");
                      router.replace(`?app=${app}&at=${Date.now()}#add-agent`);
                    }}
                    className="underline underline-offset-2"
                  >
                    Change
                  </Link>
                </>
              )}
            </p>
          </div>
          <span className="hidden sm:block">
            <ActivitySparkline days={activity[row.id]} />
          </span>
          {/* As wide as an agent's chevron and ⋯ (AgentCard), so the charts line up. */}
          <div className="flex w-28 shrink-0 justify-end">
          {/* aria-disabled while saving, not disabled, so focus stays put. */}
          <Button
            variant="outline"
            size="xs"
            aria-disabled={pending || undefined}
            onClick={() => !pending && tap.confirm(() => cutOff(row.id, row.run, row.fallback), row.id)}
            className={`shrink-0 ${tap.isArmed(row.id) ? ARMED_BUTTON : "text-muted-foreground aria-disabled:opacity-50"}`}
          >
            <PendingLabel pending={pending && busy === row.id} pendingLabel={row.action === "Disconnect" ? "Disconnecting" : "Revoking"}>
              {tap.isArmed(row.id) ? "Confirm?" : row.action}
            </PendingLabel>
          </Button>
          </div>
        </li>
      ))}
    </>
  );
}
