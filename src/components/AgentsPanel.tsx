"use client";

import { useId, useState, useTransition } from "react";
import { ChevronDown, MoreHorizontal, Plus } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  actAsYouAction,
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
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { CopyButton } from "@/components/ui/copy-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { AgentView } from "@/core/agents";
import { type OAuthAppName, signsIn as isSignInApp } from "@/core/agent-apps";
import type { ListAccess, ListRole } from "@/core/schema";
import { ActivitySparkline } from "./ActivitySparkline";
import { ListPicker, PickedCount } from "./ListPicker";
import { RelativeTime } from "./RelativeTime";
import { Fold } from "@/components/ui/fold";
import { AgentAvatar } from "./UserAvatar";
import { AppTile } from "./ConnectedApps";
import { ARMED_MENU_ITEM, useTapToConfirm } from "./use-tap-to-confirm";

/** A list the viewer can open, for joining an agent to it. */
export type JoinableList = {
  id: string;
  name: string;
  icon: string | null;
  homepageUrl: string | null;
  access: ListAccess;
  admin: boolean;
  /** The Space it's in, or null for one of the viewer's own. */
  space: { id: string; name: string; icon: string | null } | null;
};

const ACCESS_ROLE: Record<ListAccess, ListRole> = { edit: "editor", comment: "commenter", view: "viewer" };

/**
 * Put the agent on exactly the lists `ids`, from those it's on (`on`): joins
 * each added list at the most its owner can do there (createAppAgent's rule),
 * and takes it off each removed one. One that fails doesn't stop the rest;
 * the first failure is thrown once they've all run. Used by the agent's row
 * and by its app's tile on Add an agent, so a tick saves the same from both.
 */
export async function saveAgentLists(agentId: string, lists: JoinableList[], on: string[], ids: string[]): Promise<void> {
  const saves = [
    ...lists
      .filter((l) => ids.includes(l.id) && !on.includes(l.id))
      .map((l) => () => joinListAction(agentId, l.id, ACCESS_ROLE[l.access])),
    ...on.filter((id) => !ids.includes(id)).map((id) => () => removeMemberAction(id, agentId)),
  ];
  let failed: unknown = null;
  for (const save of saves) {
    try {
      await save();
    } catch (e) {
      unstable_rethrow(e);
      failed ??= e;
    }
  }
  if (failed) throw failed;
}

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
 * Making an agent of your own, under Settings → Agents' Custom: its name,
 * handle and, if Sidetrack should send it work, delivery URL; then its key,
 * and its signing secret if it has a delivery URL, shown once.
 * Holds the form while it saves and reports a failure inline, as the other
 * settings panels do.
 */
export function NewAgent({
  ownerHandle,
  lists,
}: {
  /** The viewer's username, which starts each agent's full handle. */
  ownerHandle: string;
  /** The lists it can be made on, as for an app's own agent. */
  lists: JoinableList[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({ name: "", handle: "", url: "" });
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ name: string; key: string; secret: string | null } | null>(null);
  // An agent on no list sees nothing, so it needs one before it's made.
  const ready = form.name.trim() && form.handle.trim() && picked.length > 0;

  function onCreate() {
    if (!ready || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const { agent, key, secret } = await createAgentAction({ ...form, projectIds: picked });
        // The secret signs what Sidetrack sends it, so one it never sends to has no use for it.
        setCreated({ name: agent.name, key, secret: agent.reachable ? secret : null });
        setForm({ name: "", handle: "", url: "" });
        setPicked([]);
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(messageOf(e, "Couldn't make the agent."));
      }
    });
  }

  return (
    <div className="space-y-3">
      {/* Held while it saves: dimmed, and edits ignored, so nothing typed meanwhile is lost. */}
      <form action={onCreate} className="space-y-2 transition-opacity aria-busy:opacity-60" aria-busy={pending}>
        <Input
          value={form.name}
          onChange={(e) => !pending && setForm({ ...form, name: e.target.value })}
          aria-disabled={pending || undefined}
          placeholder="Name, e.g. Triage bot"
          aria-label="Name"
          autoComplete="off"
        />
        <div className="flex items-center rounded-md border border-input pl-2.5 text-sm focus-within:ring-2 focus-within:ring-ring/50">
          <span className="shrink-0 text-muted-foreground">@{ownerHandle}/</span>
          <input
            value={form.handle}
            onChange={(e) => !pending && setForm({ ...form, handle: e.target.value })}
            aria-disabled={pending || undefined}
            placeholder="triage"
            aria-label="Handle"
            autoComplete="off"
            className="h-9 min-w-0 flex-1 bg-transparent pr-2.5 outline-none"
          />
        </div>
        <Input
          value={form.url}
          onChange={(e) => !pending && setForm({ ...form, url: e.target.value })}
          aria-disabled={pending || undefined}
          placeholder="Delivery URL (optional): https://…"
          aria-label="Delivery URL"
          autoComplete="off"
        />
        <div className="space-y-2 pt-1">
          <p className="text-xs font-medium">Lists it can work on</p>
          <ListPicker lists={lists} value={picked} locked={pending} onChange={setPicked} />
          <PickedCount n={picked.length} />
        </div>
        {/* aria-disabled while saving, not disabled, so focus stays put. */}
        <Button
          type="submit"
          size="sm"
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

      {created && (
        <OnceBox
          title={
            created.secret
              ? `Copy ${created.name}'s key and signing secret now. They won't be shown again.`
              : `Copy ${created.name}'s key now. It won't be shown again.`
          }
          values={[
            { label: "API key: the agent calls Sidetrack's MCP server with it, as itself.", value: created.key },
            ...(created.secret
              ? [{ label: "Signing secret: whatever receives its requests checks them with it.", value: created.secret }]
              : []),
          ]}
          onDone={() => setCreated(null)}
        />
      )}
    </div>
  );
}

/**
 * The agents someone made, each a row of Settings → Agents' list that opens
 * to the lists it's on, ticked in a checklist, and checking it's reached. Every change holds its card until the server
 * answers and reports a failure on it.
 */
export function AgentCards({
  agents,
  lists,
  activity,
  connected,
}: {
  agents: AgentView[];
  lists: JoinableList[];
  /** Changes per day, by agent id (agentActivity). */
  activity: Record<string, number[]>;
  /** The apps that sign in which are connected, such as claude.ai. */
  connected: OAuthAppName[];
}) {
  return agents.map((a) => (
    <AgentCard
      key={a.id}
      agent={a}
      lists={lists}
      activity={activity[a.id]}
      connected={!!a.app && (connected as string[]).includes(a.app)}
    />
  ));
}

/** The app an agent was made for, when it signs in (claude.ai) rather than calling in with a key. */
function signsIn(agent: AgentView): OAuthAppName | null {
  return isSignInApp(agent.app) ? agent.app : null;
}

/** Its last delivery, in a few words, coloured by how it went. */
function Delivery({ last }: { last: AgentView["lastDelivery"] }) {
  if (!last) return <>nothing delivered yet</>;
  return (
    <>
      <span className={last.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>
        {last.ok ? `answered ${last.status}` : last.status ? `failed: answered ${last.status}` : "failed: couldn't reach it"}
      </span>{" "}
      <RelativeTime ts={last.at} />
    </>
  );
}

function AgentCard({
  agent,
  lists,
  activity,
  connected,
}: {
  agent: AgentView;
  lists: JoinableList[];
  activity: number[] | undefined;
  connected: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const tap = useTapToConfirm();
  const [error, setError] = useState<string | null>(null);
  // Credentials shown once, each until it's copied: a new one never hides
  // another not yet copied, only an older one of the same kind it replaces.
  type Once = { title: string; label: string; value: string };
  const [shown, setShownList] = useState<Once[]>([]);
  const setShown = (once: Once) => setShownList((all) => [...all.filter((o) => o.label !== once.label), once]);
  const [editingUrl, setEditingUrl] = useState(false);
  const [url, setUrl] = useState("");
  const [test, setTest] = useState<string | null>(null);
  // Folded: its name, lists and last delivery are on the row.
  const [open, setOpen] = useState(false);
  const bodyId = useId();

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
  const last = agent.lastDelivery;
  // claude.ai or ChatGPT, which sign in as it: no key to replace, nowhere to deliver to.
  const app = signsIn(agent);

  // The agent's actions, from its ⋯ and from right-click on its card.
  const actions = app ? (
    <>
      <DropdownMenuItem onClick={() => hold(() => actAsYouAction(app), "Couldn't switch it to acting as you.")}>
        Act as you instead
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
        {/* Deleting it disconnects the app too, so it never falls back to acting as you. */}
        {tap.isArmed(agent.id) ? "Confirm?" : connected ? "Disconnect and delete" : "Delete agent"}
      </DropdownMenuItem>
    </>
  ) : (
    <>
      <DropdownMenuItem onClick={() => (setEditingUrl(true), setOpen(true))}>
        {agent.reachable ? "Change delivery URL…" : "Add delivery URL…"}
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={() =>
          hold(async () => {
            const { key } = await rotateAgentKeyAction(agent.id);
            setOpen(true);
            setShown({ title: `Copy ${agent.name}'s new API key now. The old one has stopped working.`, label: "API key", value: key });
          }, "Couldn't replace the key.")
        }
      >
        Replace API key
      </DropdownMenuItem>
      {/* The secret signs what Sidetrack sends it, so one it never sends to has no use for it. */}
      {agent.reachable && (
      <DropdownMenuItem
        onClick={() =>
          hold(async () => {
            const { secret } = await rotateAgentSecretAction(agent.id);
            setOpen(true);
            setShown({ title: `Copy ${agent.name}'s new signing secret now. Requests are signed with it from now on.`, label: "Signing secret", value: secret });
          }, "Couldn't replace the secret.")
        }
      >
        Replace signing secret
      </DropdownMenuItem>
      )}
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

  const joined = agent.lists.filter((l) => l.status !== "pending").length;
  return (
    <ContextMenu onOpenChange={(open, details) => open && pending && details.cancel()}>
      <ContextMenuTrigger
        render={
          <li
            aria-label={agent.name}
            aria-busy={pending}
            className="transition-opacity aria-busy:opacity-60"
          />
        }
      >
        <div className="flex items-center gap-1 pr-3">
          {/* The row opens to its lists and deliveries, which most visits don't need. */}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen(!open)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-3 pl-4 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {/* One made for an app wears its mark, as the app's other rows do; else violet, as agents are wherever they're assigned. */}
            {agent.app ? <AppTile name={agent.app} /> : <AgentAvatar agent={{ id: agent.id, name: agent.name }} size={32} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{agent.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                <span className="font-mono">@{agent.fullHandle}</span> ·{" "}
                {joined === 0 ? "on no lists" : `on ${joined} ${joined === 1 ? "list" : "lists"}`} ·{" "}
                {app
                  ? connected
                    ? `signed in from ${app === "ChatGPT" ? "chatgpt.com" : "claude.ai"}`
                    : "not connected yet"
                  : agent.reachable
                    ? <Delivery last={last} />
                    : "calls in with its key"}
              </span>
            </span>
            <span className="hidden sm:block">
              <ActivitySparkline days={activity} />
            </span>
            {/* With the ⋯ after it, as wide as an app's button (ConnectedApps), so the charts line up. */}
            <span className="flex w-[5.25rem] shrink-0 justify-end">
              <ChevronDown
                className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
              />
            </span>
          </button>
          <DropdownMenu onOpenChange={(o, details) => o && pending && details.cancel()}>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={`${agent.name}'s options`} />}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">{actions}</DropdownMenuContent>
          </DropdownMenu>
        </div>

        <Fold id={bodyId} open={open} className="space-y-4 pr-4 pb-4 pl-[60px]">
        {shown.map((once) => (
          <OnceBox
            key={once.label}
            title={once.title}
            values={[once]}
            onDone={() => setShownList((all) => all.filter((o) => o !== once))}
          />
        ))}

        {editingUrl && (
          <form
            className="flex gap-2"
            action={() => {
              if (!url.trim()) return;
              hold(async () => {
                const { secret } = await setAgentUrlAction(agent.id, url);
                setEditingUrl(false);
                setUrl("");
                if (secret) {
                  setShown({
                    title: `Copy ${agent.name}'s signing secret now. Requests to its delivery URL are signed with it.`,
                    label: "Signing secret",
                    value: secret,
                  });
                }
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

        <div className="space-y-2">
          <p className="flex items-baseline justify-between text-xs">
            <span className="font-medium">Lists it can work on</span>
            <span className="text-muted-foreground tabular-nums">
              {joined} of {lists.length}
            </span>
          </p>
          {/* Each tick saves on its own, at the most the owner can do there (createAppAgent's rule). */}
          <ListPicker
            lists={lists}
            value={agent.lists.map((l) => l.projectId)}
            waiting={agent.lists.filter((l) => l.status === "pending").map((l) => l.projectId)}
            locked={pending}
            tall
            onChange={(ids) =>
              // One tick, or a Space's Select all or Clear: every list it changed, in turn.
              hold(
                () => saveAgentLists(agent.id, lists, [...on], ids),
                ids.some((id) => !on.has(id)) ? "Couldn't add it to the list." : "Couldn't take it off the list.",
              )
            }
          />
        </div>

          {/* What it's called in with and, for one Sidetrack starts, how that last went. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-3 text-xs text-muted-foreground">
            {app ? (
              <span>
                {connected
                  ? `${app} signs in as this agent. Changes to its lists take effect on its next request.`
                  : `Connect ${app} from Add an agent above, and it works as this agent.`}
              </span>
            ) : (
              <span>
                Key <span className="font-mono">{agent.keyPrefix ?? "none"}…</span> · last used{" "}
                <RelativeTime ts={agent.keyLastUsedAt} />
              </span>
            )}
            {agent.reachable && (
              <>
                <span>
                  Last delivery: <Delivery last={last} />
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  aria-disabled={pending || undefined}
                  className="ml-auto aria-disabled:opacity-50"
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
                {test && <span role="status" className="basis-full">{test}</span>}
              </>
            )}
          </div>
        </Fold>

        {error && <p role="alert" className="px-4 pb-3 text-xs text-destructive">{error}</p>}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">{actions}</ContextMenuContent>
    </ContextMenu>
  );
}
