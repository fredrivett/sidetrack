"use client";

import { useState, useTransition } from "react";
import { KeyRound } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { createApiKeyAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { PendingLabel } from "@/components/ui/pending-label";
import { ClaudeCodeMark, ClaudeMark, CursorMark, OpenAIMark } from "./AppMarks";

type Client = "claude.ai" | "ChatGPT" | "Claude Code" | "Cursor";
const CLIENTS: { name: Client; Mark: (p: { className?: string }) => React.ReactNode }[] = [
  { name: "claude.ai", Mark: ClaudeMark },
  { name: "ChatGPT", Mark: OpenAIMark },
  { name: "Claude Code", Mark: ClaudeCodeMark },
  { name: "Cursor", Mark: CursorMark },
];

const link = "underline underline-offset-2";

/**
 * Where each client takes Sidetrack, and each value to paste there, in the
 * fields its own setup asks for (checked against their docs, Dec 2026).
 * claude.ai and ChatGPT sign in by OAuth, so they need only the URL; Claude
 * Code and Cursor take a key in a header (`needsKey`).
 */
function setup(
  client: Client,
  mcp: string,
  key: string,
): { needsKey: boolean; steps: React.ReactNode; fields: { label: string; value: string }[] } {
  switch (client) {
    case "claude.ai":
      return {
        needsKey: false,
        steps: (
          <>
            In claude.ai, open{" "}
            <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" className={link}>
              Customize → Connectors
            </a>
            , press <b>+ Add</b> and choose <b>Add custom connector</b>. Paste this URL, press <b>Add</b>, then{" "}
            <b>Connect</b>: Sidetrack asks you to sign in and press Allow. It then works in the Claude desktop and
            phone apps too. On a Team or Enterprise plan, an owner adds it in Organization settings, and each
            person presses Connect.
          </>
        ),
        fields: [{ label: "Server URL", value: mcp }],
      };
    case "ChatGPT":
      return {
        needsKey: false,
        steps: (
          <>
            In ChatGPT on the web, open{" "}
            <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer" className={link}>
              Plugins
            </a>
            , press <b>+</b> and choose <b>Add custom MCP server</b>. Paste this as the Server URL, leave
            authentication on <b>OAuth</b>, then <b>Create as a plugin</b> and install it: Sidetrack asks you to
            sign in and press Allow. Business and Enterprise plans can make changes; Pro can only read your lists.
          </>
        ),
        fields: [{ label: "Server URL", value: mcp }],
      };
    case "Claude Code":
      return {
        needsKey: true,
        steps: <>Run this in your terminal.</>,
        fields: [
          {
            label: "Command",
            value: `claude mcp add --transport http sidetrack ${mcp} \\\n  --header "Authorization: Bearer ${key}"`,
          },
        ],
      };
    case "Cursor":
      return {
        needsKey: true,
        steps: (
          <>
            Add this to <code className="font-mono">~/.cursor/mcp.json</code>, or merge it into the{" "}
            <code className="font-mono">mcpServers</code> you have.
          </>
        ),
        fields: [
          {
            label: "mcp.json",
            value: JSON.stringify(
              { mcpServers: { sidetrack: { url: mcp, headers: { Authorization: `Bearer ${key}` } } } },
              null,
              2,
            ),
          },
        ],
      };
  }
}

/**
 * Connecting the AI app someone already uses: pick it, make a key for it, and
 * copy what to paste, with this instance's address and the key filled in.
 */
export function ConnectClients({ baseUrl }: { baseUrl: string }) {
  const router = useRouter();
  const [client, setClient] = useState<Client>("claude.ai");
  const [pending, startTransition] = useTransition();
  // The keys made here, one per client, kept while the page is open so
  // connecting a second app doesn't lose the first's: each is shown only now.
  const [made, setMade] = useState<Partial<Record<Client, string>>>({});
  const [error, setError] = useState<string | null>(null);

  const key = made[client] ?? null;
  const { needsKey, steps, fields } = setup(client, `${baseUrl}/mcp`, key ?? "sk_…");

  function onMakeKey() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const { plaintext } = await createApiKeyAction(client);
        setMade((m) => ({ ...m, [client]: plaintext }));
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(e instanceof Error ? e.message : "Couldn't make a key. Please try again.");
      }
    });
  }

  return (
    <section aria-labelledby="connect-clients" className="space-y-3 rounded-lg border border-border p-4">
      <div className="space-y-1">
        <h2 id="connect-clients" className="text-sm font-medium">
          Connect Claude, ChatGPT or Cursor
        </h2>
        <p className="text-sm text-muted-foreground">
          Use Sidetrack from the AI app you already work in: it can add items, pick them up and tick them off.
          It acts as you, on every list you can open.
        </p>
      </div>
      <div role="group" aria-label="App" className="flex flex-wrap gap-1.5">
        {CLIENTS.map(({ name, Mark }) => (
          <Button
            key={name}
            size="sm"
            variant={name === client ? "secondary" : "ghost"}
            aria-pressed={name === client}
            onClick={() => setClient(name)}
          >
            <Mark className="size-4" />
            {name}
          </Button>
        ))}
      </div>
      <ol className="list-decimal space-y-3 pl-5 text-sm marker:text-muted-foreground">
        {needsKey && (
          <li className="space-y-2">
            {key ? (
              <p>Your key is in the setup below. Copy it now: it won&apos;t be shown again.</p>
            ) : (
              <>
                <p>Make a key for {client}.</p>
                {/* aria-disabled while saving, not disabled, so focus stays put. */}
                <Button size="sm" onClick={onMakeKey} aria-disabled={pending || undefined} className="aria-disabled:opacity-50">
                  <PendingLabel pending={pending} icon={KeyRound} pendingLabel="Making key">
                    Make a key
                  </PendingLabel>
                </Button>
                {error && <p role="alert" className="text-destructive">{error}</p>}
              </>
            )}
          </li>
        )}
        <li className="space-y-2">
          <p>{steps}</p>
          {fields.map(({ label, value }) => (
            <div key={label} className="space-y-1.5">
              {fields.length > 1 && <p className="text-xs text-muted-foreground">{label}</p>}
              <pre
                aria-label={`${client} ${label}`}
                className="overflow-x-auto whitespace-pre-wrap break-all rounded border bg-muted/40 px-2 py-1.5 font-mono text-xs"
              >
                {value}
              </pre>
              {(key || !needsKey) && <CopyButton value={value}>Copy</CopyButton>}
            </div>
          ))}
        </li>
      </ol>
    </section>
  );
}
