import type { Metadata } from "next";
import Link from "next/link";
import { SettingsHeader } from "@/components/SettingsHeader";
import { ApiKeysPanel } from "@/components/ApiKeysPanel";
import { listApiKeys } from "@/core/api-keys";
import { getDb } from "@/core/db";
import { requireUserId } from "@/auth/session";

export const metadata: Metadata = { title: "API keys" };

export const dynamic = "force-dynamic";

export default async function ApiKeysPage() {
  const userId = await requireUserId();
  const { db } = getDb();
  const keys = listApiKeys(db, userId);

  return (
    <>
      <SettingsHeader title="API keys">
        Keys authenticate MCP clients (Claude Desktop, claude.ai
        connectors, scripts). Pass the key via{" "}
        <code className="font-mono">Authorization: Bearer …</code> or{" "}
        <code className="font-mono">?key=…</code> on the{" "}
        <code className="font-mono">/mcp</code> URL. A key acts as you, on
        every list you can open. For an agent that should see only some lists,
        and that Sidetrack can start, make it an{" "}
        <Link href="/settings/agents" className="underline underline-offset-2">
          agent
        </Link>{" "}
        instead.
      </SettingsHeader>
      <ApiKeysPanel initial={keys} />
    </>
  );
}
