"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { sendFeedbackAction } from "@/app/actions";
import { FEEDBACK_MAX } from "@/lib/feedback";
import {
  type ComponentRenders,
  formatRenderReport,
  type LongFrame,
  REACT_SCAN_STORAGE_KEY,
  type SlowKey,
} from "@/lib/reactScan";
import { posthogLinks } from "@/lib/posthogLinks";
import { RELEASE } from "@/lib/release";
import { runAction } from "./run-action";
import { useStoredState } from "./use-stored-state";

// React Scan (react-scan.com) outlines each component as it re-renders, on
// the live site, for an admin who turns it on in their browser (the account
// menu's Admin group, ⌘K). It hooks into React as React loads, so turning it
// on or off reloads the page (REACT_SCAN_HOOK_SCRIPT in the root layout).
// While it's on, what re-rendered and which key presses were slow are
// counted, and "Send render report" files them as feedback, which agents read.

/** Whether React Scan is on in this browser, and the admin tools for it. */
export function useReactScan() {
  const [on, setOn] = useStoredState(REACT_SCAN_STORAGE_KEY, false);
  return {
    on,
    toggle() {
      setOn(!on);
      location.reload();
    },
    send: sendRenderReport,
  };
}

/** Starts React Scan when it's on. Mounted only for admins. */
export function ReactScan() {
  const { on } = useReactScan();
  useEffect(() => {
    // Turned on in another tab, this page's React loaded without the hook,
    // so React Scan would see nothing: it starts here on the next load.
    if (!on || started || !reactHooked()) return;
    started = true;
    watchKeysAndFrames();
    const loaded = import("react-scan").then(({ scan, ReactScanInternals }) => {
      internals = ReactScanInternals;
      scan({
        // Production is where the lag is, and only an admin gets here.
        dangerouslyForceRunInProduction: true,
        // Its first look at the page counts what was already there as
        // having rendered again: start counting after it.
        onCommitFinish() {
          if (counting) return;
          counting = true;
          reset();
        },
        onRender(fiber) {
          const counted = componentOf(fiber.type, fiber);
          if (!fiber.alternate) {
            counted.mounts += 1;
            return;
          }
          counted.updates += 1;
          for (const cause of causesOf(fiber, fiber.alternate)) {
            counted.causes.set(cause, (counted.causes.get(cause) ?? 0) + 1);
          }
        },
      });
    });
    void runAction(loaded, "load React Scan").then((ok) => {
      if (!ok) started = false;
    });
  }, [on]);
  return null;
}

/** Whether React registered with a devtools hook as it loaded: ours or React DevTools'. */
function reactHooked(): boolean {
  const hook = (window as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: { renderers?: Map<unknown, unknown> } })
    .__REACT_DEVTOOLS_GLOBAL_HOOK__;
  return (hook?.renderers?.size ?? 0) > 0;
}

/** The most slow keys and long frames kept: the latest, if a report waits long. */
const KEEP = 500;

let started = false;
let counting = false;
let sending = false;
let internals: { instrumentation: { isPaused: { value: boolean } } | null } | null = null;
let since = 0;
let keys = 0;
let slowKeys: SlowKey[] = [];
let longFrames: LongFrame[] = [];
/** By component, not name: production's short names repeat. */
let components = new Map<unknown, ComponentRenders>();

function reset() {
  since = performance.now();
  keys = 0;
  slowKeys = [];
  longFrames = [];
  components = new Map();
}

function componentOf(type: unknown, fiber: { child: unknown }): ComponentRenders {
  let counted = components.get(type);
  if (!counted) {
    counted = { name: `${nameOf(type)} ${hostOf(fiber)}`, updates: 0, mounts: 0, causes: new Map() };
    components.set(type, counted);
  }
  return counted;
}

type Rendered = { memoizedProps: unknown; memoizedState: unknown };

/**
 * Which props changed since its last render (added, removed or new), whether
 * its state did (useState, useReducer, useSyncExternalStore), and when
 * neither: "parent rendered", for new props with the same values, or else
 * "context".
 */
function causesOf(fiber: Rendered, before: Rendered): string[] {
  const props = fiber.memoizedProps as Record<string, unknown> | null;
  const old = before.memoizedProps as Record<string, unknown> | null;
  const causes =
    props && old && props !== old
      ? [...new Set([...Object.keys(props), ...Object.keys(old)])]
          .filter((key) => !Object.is(props[key], old[key]))
          .map((key) => `props.${key}`)
      : [];
  if (stateChanged(fiber.memoizedState, before.memoizedState)) causes.push("state");
  if (causes.length === 0) causes.push(props === old ? "context" : "parent rendered");
  return causes;
}

type Hook = { memoizedState: unknown; queue: unknown; next: Hook | null } | null;

/**
 * Whether a useState or useReducer value changed: hooks with an update
 * queue, in order. The rest, effects among them, are new objects on every
 * render, so they'd say it changed every time.
 */
function stateChanged(now: unknown, before: unknown): boolean {
  let a = now as Hook;
  let b = before as Hook;
  // A class component's state is one object, not a list of hooks.
  if (!a || !b || typeof a !== "object" || !("next" in a)) return now !== before;
  while (a && b) {
    if (a.queue && !Object.is(a.memoizedState, b.memoizedState)) return true;
    a = a.next;
    b = b.next;
  }
  return false;
}

function nameOf(type: unknown): string {
  const t = type as { displayName?: string; name?: string; render?: { name?: string }; type?: { name?: string } } | null;
  return t?.displayName || t?.name || t?.render?.name || t?.type?.name || "Anonymous";
}

/**
 * The first element a component renders, as `div[data-slot=dialog-popup]`:
 * what says which component it is when production has shortened its name.
 */
function hostOf(fiber: { child: unknown }): string {
  const el = firstHost(fiber.child as Fiber)?.stateNode;
  if (!(el instanceof Element)) return "(no element)";
  // Only role's and data-slot's values: the others, aria-label among them,
  // can hold what people wrote.
  const attrs = [...el.attributes]
    .filter((a) => a.name === "role" || a.name.startsWith("data-") || a.name === "aria-label")
    .slice(0, 3)
    .map((a) => (a.name === "role" || a.name === "data-slot" ? `[${a.name}=${a.value.slice(0, 30)}]` : `[${a.name}]`));
  return `<${el.localName}${attrs.join("")}>`;
}

type Fiber = { type: unknown; stateNode: unknown; child: Fiber; sibling: Fiber } | null;

/** The first element in these fibers' trees, past text and components. */
function firstHost(fiber: Fiber): Fiber {
  for (let f = fiber; f; f = f.sibling) {
    if (typeof f.type === "string") return f;
    const found = firstHost(f.child);
    if (found) return found;
  }
  return null;
}

/** The events one key press sends to a text field, keydown first. */
const KEY_EVENTS = new Set(["keydown", "keypress", "beforeinput", "input"]);

function watchKeysAndFrames() {
  reset();
  addEventListener("keydown", () => (keys += 1), true);
  new PerformanceObserver((list) => {
    const entries = list.getEntries() as PerformanceEventTiming[];
    for (const key of entries) {
      if (key.name !== "keydown") continue;
      // A text field's onChange, and so React's render, runs on the press's
      // input event, not its keydown; its entries end at the same frame.
      const end = key.startTime + key.duration;
      const handlers = entries
        .filter((e) => KEY_EVENTS.has(e.name) && e.startTime >= key.startTime && e.startTime < end)
        .reduce((sum, e) => sum + e.processingEnd - e.processingStart, 0);
      const waiting = key.processingStart - key.startTime;
      if (slowKeys.length >= KEEP) slowKeys.shift();
      slowKeys.push({
        total: Math.round(key.duration),
        waiting: Math.round(waiting),
        scripts: Math.round(handlers),
        drawing: Math.round(Math.max(0, key.duration - waiting - handlers)),
      });
    }
  }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
  try {
    new PerformanceObserver((list) => {
      for (const f of list.getEntries() as unknown as LoafEntry[]) {
        if (longFrames.length >= KEEP) longFrames.shift();
        longFrames.push({
          ms: Math.round(f.duration),
          styleLayout: f.styleAndLayoutStart ? Math.round(f.startTime + f.duration - f.styleAndLayoutStart) : 0,
          scripts: [...f.scripts]
            .sort((a, b) => b.duration - a.duration)
            .slice(0, 3)
            .map((s) => `${Math.round(s.duration)} ms ${s.invoker || s.invokerType} ${s.sourceFunctionName} ${s.sourceURL.split("/").pop()}`),
        });
      }
    }).observe({ type: "long-animation-frame" });
  } catch {
    // Safari and Firefox don't report long frames.
  }
}

/** A Long Animation Frame entry: Chrome's, not yet in TypeScript's DOM types. */
interface LoafEntry {
  startTime: number;
  duration: number;
  styleAndLayoutStart: number;
  scripts: { duration: number; invoker: string; invokerType: string; sourceFunctionName: string; sourceURL: string }[];
}

/** Files what's been counted since it started, or since the last report, as feedback. */
async function sendRenderReport() {
  if (sending) return;
  sending = true;
  try {
    await send();
  } finally {
    sending = false;
  }
}

async function send() {
  const message = formatRenderReport(
    {
      paused: internals?.instrumentation?.isPaused.value ?? false,
      ms: performance.now() - since,
      page: location.pathname,
      browser: navigator.userAgent.replace(/^.*\) /, ""),
      dpr: devicePixelRatio,
      elements: document.getElementsByTagName("*").length,
      keys,
      slowKeys,
      longFrames,
      components: [...components.values()],
    },
    FEEDBACK_MAX,
  );
  let ref = "";
  // The menu or palette it's sent from has closed: the toast says it's going.
  const sending = toast.loading("Sending the render report…");
  const sent = await runAction(
    sendFeedbackAction({
      kind: "render-report",
      message,
      page: location.pathname + location.search,
      release: RELEASE || null,
      ...posthogLinks(),
    }).then((filed) => {
      ref = filed.ref;
    }),
    "send the render report",
  );
  if (!sent) {
    toast.dismiss(sending);
    return;
  }
  reset();
  toast.success(`Sent the render report as ${ref}`, { id: sending });
}
