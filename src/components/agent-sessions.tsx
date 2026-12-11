"use client";

import {
  createContext,
  type ReactNode,
  type TransitionStartFunction,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { StartableAgent } from "@/core/agentSessions";
import type { AgentSession } from "@/core/schema";
import type { BoardItem } from "@/core/boardItems";
import { useItemSaves } from "./item-saves";
import { useSameContent } from "./use-same-content";
import { runAction } from "./run-action";
import type { AgentAvatarView } from "./UserAvatar";

/** An agent with no report for this long shows as idle rather than working. */
const IDLE_AFTER_MS = 15 * 60_000;
const TICK_MS = 60_000;

// The viewer's agents Sidetrack can start, and the lists they may start them on.
const StartableContext = createContext<{
  viewerId: string | null;
  agents: StartableAgent[];
  lists: ReadonlySet<string>;
}>({ viewerId: null, agents: [], lists: new Set() });

// One minute clock for every agent on the page, so working turns idle on time.
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function tick() {
  now = Date.now();
  for (const l of listeners) l();
}
function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (listeners.size === 1) {
    tick();
    timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    }
  };
}

const noSubscribe = () => () => {};

/**
 * The time, to the minute, or null during the server render and hydration,
 * where every open session counts as working. Only a caller that needs it
 * (`active`) follows the clock, so rows without an agent never re-render.
 */
function useMinuteClock(active: boolean): number | null {
  return useSyncExternalStore(
    active ? subscribe : noSubscribe,
    () => (active ? now : 0),
    () => null,
  );
}

const NO_AGENTS: StartableAgent[] = [];

/**
 * The viewer's agents, for every row's and dialog's assignee picker. An
 * item's own sessions come with it (BoardItem), and stay current with the
 * rest of the board: agents' reports are audited, so each one reloads it
 * (LiveUpdates).
 */
export function StartableAgentsProvider({
  viewerId,
  startable: sentStartable = NO_AGENTS,
  startableIn = [],
  children,
}: {
  /** Whose agents the pickers offer and can stop. */
  viewerId: string;
  startable?: StartableAgent[];
  startableIn?: string[];
  children: ReactNode;
}) {
  const startable = useSameContent(sentStartable);
  // Joined so the set (and every picker) only changes when the lists do.
  const listsKey = startableIn.join(",");
  const startableValue = useMemo(
    () => ({
      viewerId,
      agents: startable,
      lists: new Set(listsKey ? listsKey.split(",") : []),
    }),
    [viewerId, startable, listsKey],
  );
  return <StartableContext value={startableValue}>{children}</StartableContext>;
}

/** One of the viewer's agents as the assignee picker lists it. */
export type AgentOption = Omit<StartableAgent, "reachable"> & { working: boolean };

/**
 * The viewer's agents for an item's assignee picker, and how to start or stop
 * one. They're offered on open items in lists the viewer can start them on
 * (see StartableAgentsProvider); one that hasn't joined the list is refused
 * with a toast. One of theirs already working on the item is listed
 * whatever else is true, so it can always be stopped.
 * The change holds: `start` is the item's transition, which dims it until the
 * agent's webhook answers, and a failure says so in a toast.
 */
export function useAgentAssignment(
  item: Pick<BoardItem, "id" | "projectId" | "completedAt" | "agentSessions">,
  start: TransitionStartFunction,
): { agentOptions: AgentOption[]; setAgent: (agentId: string, on: boolean) => void } {
  const startable = useContext(StartableContext);
  const sessions = item.agentSessions;
  const { startAgent, stopAgent } = useItemSaves();
  const canStart = startable.lists.has(item.projectId) && item.completedAt === null;
  const agentOptions = useMemo(() => {
    // A session's user is the agent itself (agentSessions.ts).
    const mine = new Set(startable.agents.map((a) => a.agentId));
    const working = sessions
      .filter((s) => s.finishedAt === null && mine.has(s.userId))
      .map((s) => ({ agentId: s.userId, name: s.agentName, working: true }));
    const idle = canStart
      ? startable.agents
          // Offered to start only if Sidetrack can reach it; one working is listed above to stop.
          .filter((a) => a.reachable && !working.some((w) => w.agentId === a.agentId))
          .map(({ agentId, name }) => ({ agentId, name, working: false }))
      : [];
    return [...working, ...idle].sort((a, b) => a.name.localeCompare(b.name));
  }, [startable, sessions, canStart]);
  const setAgent = useCallback(
    (agentId: string, on: boolean) => {
      const name = agentOptions.find((a) => a.agentId === agentId)?.name ?? "the agent";
      start(async () => {
        await runAction(
          on ? startAgent(item.id, agentId) : stopAgent(item.id, agentId),
          `${on ? "start" : "stop"} ${name}`,
        );
      });
    },
    [agentOptions, start, item.id, startAgent, stopAgent],
  );
  return { agentOptions, setAgent };
}

/**
 * An item's agents on it now (its open sessions, oldest first), as avatars
 * that turn idle after a quiet spell. Its sessions (BoardItem) also hold the
 * latest finished one, for the detail dialog.
 */
export function useItemAgents({ agentSessions: sessions }: Pick<BoardItem, "agentSessions">): (AgentAvatarView & {
  session: AgentSession;
})[] {
  const clock = useMinuteClock(sessions.some((s) => s.finishedAt === null));
  return useMemo(
    () =>
      sessions
        .filter((s) => s.finishedAt === null)
        .map((s) => ({
          id: s.id,
          name: s.agentName,
          app: s.agentApp,
          status:
            clock === null || clock - s.lastActiveAt < IDLE_AFTER_MS
              ? ("working" as const)
              : ("idle" as const),
          session: s,
        })),
    [sessions, clock],
  );
}
