"use client";

import { useState, useTransition } from "react";
import { Bot, MoreHorizontal, Plus, X } from "lucide-react";
import { ProjectIcon } from "./ProjectIcon";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  createAgentAction,
  deleteAgentAction,
  joinListAction,
  removeMemberAction,
  rotateAgentKeyAction,
  rotateAgentSecretAction,
  sendAgentTestAction,
  setAgentUrlAction,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { CopyButton } from "@/components/ui/copy-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { AgentView } from "@/core/agents";
import { LIST_ROLES, type ListAccess, type ListRole } from "@/core/schema";
import { roleName } from "@/lib/roles";
import { RelativeTime } from "./RelativeTime";
import { RoleSelect } from "./RoleSelect";
import { ARMED_MENU_ITEM, useTapToConfirm } from "./use-tap-to-confirm";

/** A list the viewer can open, for joining an agent to it. */
export type JoinableList = {
  id: string;
  name: string;
  icon: string | null;
  homepageUrl: string | null;
  access: ListAccess;
  admin: boolean;
};

const RANK: Record<ListAccess, number> = { view: 0, comment: 1, edit: 2 };
const ROLE_ACCESS: Record<ListRole, ListAccess> = { editor: "edit", commenter: "comment", viewer: "view" };

/** What an action's rejection says, for showing inline. */
function messageOf(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

/** Credentials shown once: an agent's key, its signing secret, or both. */
function OnceBox({
  title,
  values,
  onDone,
}: {
  title: string;
  values: { label: string; value: string }[];
  onDone: () => void;
}) {
  return (
    <section className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-3 dark:border-amber-700 dark:bg-amber-950/40">
      <p className="text-sm font-medium">{title}</p>
      {values.map((v) => (
        <div key={v.label} className="space-y-1.5">
          <p className="text-xs text-muted-foreground">{v.label}</p>
          <code className="block break-all rounded border bg-background px-2 py-1.5 font-mono text-xs select-all">
            {v.value}
          </code>
          <CopyButton value={v.value}>Copy</CopyButton>
        </div>
      ))}
      <Button variant="ghost" size="sm" onClick={onDone}>
        I&apos;ve copied {values.length > 1 ? "them" : "it"}
      </Button>
    </section>
  );
}

/**
 * Settings → Agents: make an agent, see where it's on, join it to lists and
 * check it's reached. Every change holds the agent's card until the server
 * answers and reports a failure inline, as the other settings panels do.
 */
export function AgentsPanel({
  agents,
  lists,
  ownerHandle,
}: {
  agents: AgentView[];
  lists: JoinableList[];
  /** The viewer's username, which starts each agent's full handle. */
  ownerHandle: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({ name: "", handle: "", url: "" });
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ name: string; key: string; secret: string } | null>(null);
  const ready = form.name.trim() && form.handle.trim() && form.url.trim();

  function onCreate() {
    if (!ready || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const { agent, key, secret } = await createAgentAction(form);
        setCreated({ name: agent.name, key, secret });
        setForm({ name: "", handle: "", url: "" });
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(messageOf(e, "Couldn't make the agent."));
      }
    });
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium">New agent</h2>
        {/* Held while it saves: dimmed, and edits ignored, so nothing typed meanwhile is lost. */}
        <form action={onCreate} className="space-y-2 transition-opacity aria-busy:opacity-60" aria-busy={pending}>
          <Input
            value={form.name}
            onChange={(e) => !pending && setForm({ ...form, name: e.target.value })}
            aria-disabled={pending || undefined}
            placeholder="Name, e.g. Claude"
            aria-label="Name"
            autoComplete="off"
          />
          <div className="flex items-center rounded-md border border-input pl-2.5 text-sm focus-within:ring-2 focus-within:ring-ring/50">
            <span className="shrink-0 text-muted-foreground">@{ownerHandle}/</span>
            <input
              value={form.handle}
              onChange={(e) => !pending && setForm({ ...form, handle: e.target.value })}
              aria-disabled={pending || undefined}
              placeholder="claude"
              aria-label="Handle"
              autoComplete="off"
              className="h-9 min-w-0 flex-1 bg-transparent pr-2.5 outline-none"
            />
          </div>
          <Input
            value={form.url}
            onChange={(e) => !pending && setForm({ ...form, url: e.target.value })}
            aria-disabled={pending || undefined}
            placeholder="Delivery URL: https://… (where Sidetrack sends its requests)"
            aria-label="Delivery URL"
            autoComplete="off"
          />
          {/* aria-disabled while saving, not disabled, so focus stays put. */}
          <Button
            type="submit"
            disabled={!ready}
            aria-disabled={pending || undefined}
            className="aria-disabled:opacity-50"
          >
            <PendingLabel pending={pending} icon={Plus} pendingLabel="Making agent">
              Make agent
            </PendingLabel>
          </Button>
        </form>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </section>

      {created && (
        <OnceBox
          title={`Copy ${created.name}'s key and signing secret now. They won't be shown again.`}
          values={[
            { label: "API key: the agent calls Sidetrack's MCP server with it, as itself.", value: created.key },
            { label: "Signing secret: whatever receives its requests checks them with it.", value: created.secret },
          ]}
          onDone={() => setCreated(null)}
        />
      )}

      <section className="space-y-3">
        {agents.length === 0 ? (
          <p className="text-sm text-muted-foreground">No agents yet.</p>
        ) : (
          agents.map((a) => <AgentCard key={a.id} agent={a} lists={lists} />)
        )}
      </section>
    </div>
  );
}

function AgentCard({ agent, lists }: { agent: AgentView; lists: JoinableList[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const tap = useTapToConfirm();
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ title: string; label: string; value: string } | null>(null);
  const [editingUrl, setEditingUrl] = useState(false);
  const [url, setUrl] = useState("");
  const [role, setRole] = useState<ListRole>("editor");
  const [test, setTest] = useState<string | null>(null);

  // Hold the card while the change saves; a failure is said on it.
  function hold(run: () => Promise<void>, fallback: string) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        await run();
        router.refresh();
      } catch (e) {
        unstable_rethrow(e);
        setError(messageOf(e, fallback));
      }
    });
  }

  const on = new Set(agent.lists.map((l) => l.projectId));
  const joinable = lists.filter((l) => !on.has(l.id));
  const last = agent.lastDelivery;

  // The agent's actions, from its ⋯ and from right-click on its card.
  const actions = (
    <>
      <DropdownMenuItem onClick={() => setEditingUrl(true)}>Change delivery URL…</DropdownMenuItem>
      <DropdownMenuItem
        onClick={() =>
          hold(async () => {
            const { key } = await rotateAgentKeyAction(agent.id);
            setShown({ title: `Copy ${agent.name}'s new API key now. The old one has stopped working.`, label: "API key", value: key });
          }, "Couldn't replace the key.")
        }
      >
        Replace API key
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={() =>
          hold(async () => {
            const { secret } = await rotateAgentSecretAction(agent.id);
            setShown({ title: `Copy ${agent.name}'s new signing secret now. Requests are signed with it from now on.`, label: "Signing secret", value: secret });
          }, "Couldn't replace the secret.")
        }
      >
        Replace signing secret
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        closeOnClick={tap.isArmed(agent.id)}
        className={tap.isArmed(agent.id) ? ARMED_MENU_ITEM : undefined}
        onClick={() =>
          tap.confirm(() => hold(() => deleteAgentAction(agent.id), "Couldn't delete the agent."), agent.id)
        }
      >
        {tap.isArmed(agent.id) ? "Confirm delete?" : "Delete agent"}
      </DropdownMenuItem>
    </>
  );

  return (
    <ContextMenu onOpenChange={(open, details) => open && pending && details.cancel()}>
      <ContextMenuTrigger
        render={
          <article
            aria-busy={pending}
            className="space-y-3 rounded-lg border border-border p-4 transition-opacity aria-busy:opacity-60"
          />
        }
      >
        <div className="flex items-start gap-3">
          <Bot className="mt-0.5 size-5 shrink-0 text-violet-600 dark:text-violet-400" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{agent.name}</p>
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">@{agent.fullHandle}</span>
              {agent.keyPrefix && (
                <>
                  {" "}· key <span className="font-mono">{agent.keyPrefix}…</span> · last used{" "}
                  <RelativeTime ts={agent.keyLastUsedAt} />
                </>
              )}
            </p>
          </div>
          <DropdownMenu onOpenChange={(open, details) => open && pending && details.cancel()}>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={`${agent.name}'s options`} />}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">{actions}</DropdownMenuContent>
          </DropdownMenu>
        </div>

        {shown && <OnceBox title={shown.title} values={[shown]} onDone={() => setShown(null)} />}

        {editingUrl && (
          <form
            className="flex gap-2"
            action={() => {
              if (!url.trim()) return;
              hold(async () => {
                await setAgentUrlAction(agent.id, url);
                setEditingUrl(false);
                setUrl("");
              }, "Couldn't change the URL.");
            }}
          >
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…"
              aria-label="New delivery URL"
              className="h-8 flex-1 text-xs"
              autoComplete="off"
              autoFocus
            />
            <Button type="submit" size="sm" disabled={!url.trim()} aria-disabled={pending || undefined}>
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => (setEditingUrl(false), setUrl(""))}>
              Cancel
            </Button>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            {last ? (
              <>
                Last delivery{" "}
                <span className={last.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>
                  {last.ok ? `answered ${last.status}` : last.status ? `failed: answered ${last.status}` : "failed: couldn't reach it"}
                </span>{" "}
                <RelativeTime ts={last.at} />
              </>
            ) : (
              "Nothing delivered yet"
            )}
          </span>
          <Button
            variant="outline"
            size="xs"
            aria-disabled={pending || undefined}
            className="aria-disabled:opacity-50"
            onClick={() =>
              hold(async () => {
                setTest(null);
                const r = await sendAgentTestAction(agent.id);
                setTest(r.ok ? "Test delivered." : `Test failed: ${r.error}.`);
              }, "Couldn't send the test.")
            }
          >
            Send test
          </Button>
          {test && <span role="status">{test}</span>}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium">Lists</p>
          {agent.lists.length === 0 ? (
            <p className="text-xs text-muted-foreground">On no lists yet: it can&apos;t see anything.</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {agent.lists.map((l) => {
                const takeOff = () => hold(() => removeMemberAction(l.projectId, agent.id), "Couldn't take it off the list.");
                const takeOffLabel = l.status === "pending" ? `Withdraw request to join ${l.name}` : `Take ${agent.name} off ${l.name}`;
                return (
                // Its own right-click menu, over the agent's.
                <ContextMenu key={l.projectId} onOpenChange={(open, details) => open && pending && details.cancel()}>
                <ContextMenuTrigger
                  render={<li />}
                  className="flex items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2.5 text-xs"
                >
                  <span>{l.name}</span>
                  <span className="text-muted-foreground">
                    · {l.status === "pending" ? "waiting for its admin" : roleName(l.role)}
                  </span>
                  <button
                    type="button"
                    aria-label={takeOffLabel}
                    aria-disabled={pending || undefined}
                    className="rounded-full p-0.5 hover:bg-accent aria-disabled:opacity-50"
                    onClick={takeOff}
                  >
                    <X className="size-3" />
                  </button>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem variant="destructive" onClick={takeOff}>
                    <X />
                    {takeOffLabel}
                  </ContextMenuItem>
                </ContextMenuContent>
                </ContextMenu>
                );
              })}
            </ul>
          )}
          {joinable.length > 0 && (
            <div className="flex items-center gap-2">
              <DropdownMenu onOpenChange={(open, details) => open && pending && details.cancel()}>
                <DropdownMenuTrigger
                  render={<Button variant="outline" size="xs" aria-disabled={pending || undefined} className="aria-disabled:opacity-50" />}
                >
                  <Plus data-icon="inline-start" />
                  Join a list…
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuGroup>
                  <DropdownMenuLabel>Joins as: {roleName(role)}</DropdownMenuLabel>
                  {joinable.map((l) => {
                    // Never more than the viewer can do there (agents.ts).
                    const tooMuch = RANK[ROLE_ACCESS[role]] > RANK[l.access];
                    return (
                      <DropdownMenuItem
                        key={l.id}
                        disabled={tooMuch}
                        className="items-start"
                        onClick={() => hold(async () => void (await joinListAction(agent.id, l.id, role)), "Couldn't join the list.")}
                      >
                        <ProjectIcon icon={l.icon} homepageUrl={l.homepageUrl} name={l.name} size={16} className="mt-0.5" />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{l.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {tooMuch
                              ? `You can't ${l.access === "comment" ? "edit" : "change"} it yourself`
                              : l.admin
                                ? "Joins at once"
                                : "Its admin is asked first"}
                          </span>
                        </span>
                      </DropdownMenuItem>
                    );
                  })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <RoleSelect label="Join as" value={role} roles={LIST_ROLES} scope="list" disabled={pending} onChange={setRole} />
            </div>
          )}
        </div>

        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">{actions}</ContextMenuContent>
    </ContextMenu>
  );
}
