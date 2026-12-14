import type { Metadata } from "next";
import { SettingsHeader } from "@/components/SettingsHeader";
import { AgentCards, NewAgent } from "@/components/AgentsPanel";
import { ConnectClients, type SignInState } from "@/components/ConnectClients";
import { ConnectedApps } from "@/components/ConnectedApps";
import { listOAuthApps } from "@/core/oauth-apps";
import { listApiKeys, OAUTH_APPS } from "@/core/api-keys";
import { appBaseUrl } from "@/app/site";
import { isListAdmin, listAccessById } from "@/core/access";
import { agentActivity, listAgents, ownerReach } from "@/core/agents";
import { getDb } from "@/core/db";
import { listProjects } from "@/core/projects";
import { listSpaces } from "@/core/spaces";
import { getProfile } from "@/core/users";
import { requireUserId } from "@/auth/session";

export const metadata: Metadata = { title: "Agents" };

export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const userId = await requireUserId();
  const { db } = getDb();
  const access = listAccessById(db, userId);
  // The lists an agent of theirs can join: those they see whole, saying
  // whether it joins at once (they're the admin) or the admin is asked.
  const spaces = new Map(listSpaces(db, userId).map((sp) => [sp.id, { id: sp.id, name: sp.name, icon: sp.icon }]));
  const lists = listProjects(db, userId)
    .filter((p) => p.status === "active" && ownerReach(db, userId, p.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      icon: p.icon,
      homepageUrl: p.homepageUrl,
      access: access.get(p.id) ?? "view",
      admin: isListAdmin(db, userId, p),
      space: (p.spaceId && spaces.get(p.spaceId)) || null,
    }));
  const connections = listOAuthApps(db, userId);
  // Every key that acts as them, made for an app or named under Custom.
  const keys = listApiKeys(db, userId).map((k) => ({
    id: k.id,
    name: k.name,
    app: k.app,
    prefix: k.prefix,
    createdAt: k.createdAt.getTime(),
    lastUsedAt: k.lastUsedAt?.getTime() ?? null,
  }));
  const agents = listAgents(db, userId);
  // An app that acts as its own agent is that agent's row, not one of its own.
  const apps = connections.filter((a) => !a.app || !agents.some((ag) => ag.app === a.app));
  const signIn = Object.fromEntries(
    OAUTH_APPS.map((app) => {
      const agent = agents.find((a) => a.app === app);
      return [
        app,
        {
          connected: connections.some((c) => c.app === app),
          agent: agent
            ? {
                id: agent.id,
                on: agent.lists.map((l) => l.projectId),
                waiting: agent.lists.filter((l) => l.status === "pending").map((l) => l.projectId),
              }
            : null,
        },
      ];
    }),
  ) as Record<(typeof OAUTH_APPS)[number], SignInState>;
  const count = apps.length + keys.length + agents.length;
  const activity = Object.fromEntries(agentActivity(db, userId, agents.map((a) => a.id)));

  return (
    <>
      <SettingsHeader title="Agents">
        Connect the AI app you already use, or an agent of your own that
        Sidetrack can call on.
      </SettingsHeader>
      <ConnectClients
        baseUrl={await appBaseUrl()}
        lists={lists}
        signIn={signIn}
        custom={<NewAgent ownerHandle={getProfile(db, userId)?.displayUsername ?? ""} lists={lists} />}
      />
      <section aria-labelledby="your-agents" className="space-y-3">
        <h2 id="your-agents" className="flex items-baseline gap-2 text-sm font-medium">
          Your agents
          {count > 0 && <span className="text-xs font-normal tabular-nums text-muted-foreground">{count}</span>}
        </h2>
        {count === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            Nothing connected yet. Apps and agents you add show here.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            <ConnectedApps apps={apps} keys={keys} activity={activity} />
            <AgentCards
              agents={agents}
              lists={lists}
              activity={activity}
              connected={connections.flatMap((c) => (c.app ? [c.app] : []))}
            />
          </ul>
        )}
      </section>
    </>
  );
}
