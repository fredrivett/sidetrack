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

/** Where each client takes Sidetrack, and what to paste there. */
function setup(client: Client, mcp: string, key: string): { steps: React.ReactNode; snippet: string } {
  switch (client) {
    case "claude.ai":
      return {
        steps: (
          <>
            In claude.ai, open{" "}
            <a href="https://claude.ai/settings/connectors" target="_blank" rel="noreferrer" className="underline underline-offset-2">
              Settings → Connectors
            </a>
            , choose <b>Add custom connector</b>, name it Sidetrack and paste this URL. It works in the Claude
            desktop and phone apps too.
          </>
        ),
        snippet: `${mcp}?key=${key}`,
      };
    case "ChatGPT":
      return {
        steps: (
          <>
            In ChatGPT on the web, open{" "}
            <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer" className="underline underline-offset-2">
              Plugins
            </a>
            , press <b>+</b>, choose <b>Add custom MCP server</b>, paste this URL as the Server URL and set
            authentication to <b>No authentication</b> (the key is in the URL). ChatGPT only lets Business and
            Enterprise plans make changes; on Pro it can read your lists.
          </>
        ),
        snippet: `${mcp}?key=${key}`,
      };
    case "Claude Code":
      return {
        steps: <>Run this in your terminal.</>,
        snippet: `claude mcp add --transport http sidetrack ${mcp} \\\n  --header "Authorization: Bearer ${key}"`,
      };
    case "Cursor":
      return {
        steps: (
          <>
            Add this to <code className="font-mono">~/.cursor/mcp.json</code>, or merge it into the{" "}
            <code className="font-mono">mcpServers</code> you have.
          </>
        ),
        snippet: JSON.stringify(
          { mcpServers: { sidetrack: { url: mcp, headers: { Authorization: `Bearer ${key}` } } } },
          null,
          2,
        ),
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
  // The key made here, for the client it was made for: shown only once.
  const [made, setMade] = useState<{ client: Client; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const key = made?.client === client ? made.key : null;
  const { steps, snippet } = setup(client, `${baseUrl}/mcp`, key ?? "sk_…");

  function onMakeKey() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const { plaintext } = await createApiKeyAction(client);
        setMade({ client, key: plaintext });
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
        <li className="space-y-2">
          <p>{steps}</p>
          <pre
            aria-label={`${client} setup`}
            className="overflow-x-auto whitespace-pre-wrap break-all rounded border bg-muted/40 px-2 py-1.5 font-mono text-xs"
          >
            {snippet}
          </pre>
          {key && <CopyButton value={snippet}>Copy</CopyButton>}
        </li>
      </ol>
    </section>
  );
}
