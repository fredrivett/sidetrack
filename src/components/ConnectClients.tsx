"use client";

import { useState, useTransition } from "react";
import { Bot, Check, Info, KeyRound } from "lucide-react";
import { unstable_rethrow, useRouter, useSearchParams } from "next/navigation";
import { actAsYouAction, createApiKeyAction, createAppAgentAction, createAppKeyAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { PendingLabel } from "@/components/ui/pending-label";
import { ClaudeCodeMark, ClaudeMark, CursorMark, OpenAIMark } from "./AppMarks";
import { type JoinableList, saveAgentLists } from "./AgentsPanel";
import { ListPicker } from "./ListPicker";
import { type KeyApp, type OAuthAppName, signsIn } from "@/core/agent-apps";

type Client = "claude.ai" | "ChatGPT" | "Claude Code" | "Cursor";

/**
 * Where an app that signs in stands: connected or not, and the agent it acts
 * as, if any, with the lists it's on and those whose admin hasn't answered.
 */
export type SignInState = {
  connected: boolean;
  agent: { id: string; on: string[]; waiting: string[] } | null;
};
type Choice = Client | "Custom";
const CHOICES: { name: Choice; Mark: (p: { className?: string }) => React.ReactNode }[] = [
  { name: "claude.ai", Mark: ClaudeMark },
  { name: "ChatGPT", Mark: OpenAIMark },
  { name: "Claude Code", Mark: ClaudeCodeMark },
  { name: "Cursor", Mark: CursorMark },
  { name: "Custom", Mark: Bot },
];

const link = "underline underline-offset-2";
const mono = "rounded bg-muted px-1 py-0.5 font-mono text-xs";

/** One thing to do, and the value to paste while doing it, if any. */
type Step = { text: React.ReactNode; value?: { label: string; value: string } };

/**
 * How to connect each app: one action per step, with this instance's
 * address and the key filled in, in the words its own setup screens use
 * (checked against their docs, Dec 2026). claude.ai and ChatGPT sign in by
 * OAuth, so they need only the URL; Claude Code and Cursor take a key in a
 * header (`needsKey`), made in a step before these.
 */
function guide(client: Client, mcp: string, key: string): { needsKey: boolean; steps: Step[]; note?: React.ReactNode } {
  switch (client) {
    case "claude.ai":
      return {
        needsKey: false,
        steps: [
          {
            text: (
              <>
                In claude.ai, open{" "}
                <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" className={link}>
                  Customize → Connectors
                </a>
                .
              </>
            ),
          },
          { text: <>Press <b>+ Add</b>, then <b>Add custom connector</b>.</> },
          {
            text: <>Name it <b>Sidetrack</b>, paste this URL, and press <b>Continue</b>.</>,
            value: { label: "Server URL", value: mcp },
          },
          { text: <>Keep the sign-in settings Claude fills in, and press <b>Add</b>.</> },
          { text: <>Press <b>Connect</b>, sign in to Sidetrack if asked, and press <b>Allow</b>.</> },
          { text: <>In a chat, turn Sidetrack on under <b>+ → Connectors</b>.</> },
        ],
        note: (
          <>
            It works in the Claude desktop and phone apps too. On a Team or Enterprise plan, an owner adds it once
            in{" "}
            <a href="https://claude.ai/admin-settings/connectors" target="_blank" rel="noreferrer" className={link}>
              Organization settings → Connectors
            </a>
            , then each person presses <b>Connect</b> in their own Connectors.
          </>
        ),
      };
    case "ChatGPT":
      return {
        needsKey: false,
        steps: [
          {
            text: (
              <>
                In ChatGPT on the web, open{" "}
                <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer" className={link}>
                  Plugins
                </a>
                .
              </>
            ),
          },
          { text: <>Press <b>+</b>, then <b>Add custom MCP server</b>.</> },
          {
            text: <>Name it <b>Sidetrack</b>, and paste this as the <b>Server URL</b>.</>,
            value: { label: "Server URL", value: mcp },
          },
          { text: <>Leave authentication on <b>OAuth</b>.</> },
          { text: <>Tick <b>I understand and want to continue</b>, then press <b>Create as a plugin</b>.</> },
          { text: <>Install the plugin, sign in to Sidetrack, and press <b>Allow</b>.</> },
          { text: <>In a chat, type <b>@</b> and pick Sidetrack.</> },
        ],
        note: (
          <>
            Business and Enterprise plans can make changes, and only their admins and owners can add it. Pro can
            only read your lists. It can&apos;t be added from the phone app.
          </>
        ),
      };
    case "Claude Code":
      return {
        needsKey: true,
        steps: [
          {
            text: <>Run this in your terminal. It adds Sidetrack to Claude Code in every project.</>,
            value: {
              label: "Command",
              // One line, so it wraps to fit rather than breaking at a \.
              value: `claude mcp add --transport http --scope user sidetrack ${mcp} --header "Authorization: Bearer ${key}"`,
            },
          },
          {
            text: <>Check it&apos;s connected: this should say <b>Connected</b>.</>,
            value: { label: "Check", value: "claude mcp get sidetrack" },
          },
        ],
      };
    case "Cursor":
      return {
        needsKey: true,
        steps: [
          { text: <>Open <code className={mono}>~/.cursor/mcp.json</code>, or make it if it&apos;s not there.</> },
          {
            text: (
              <>
                Paste this in. If the file has servers already, add the <code className={mono}>sidetrack</code>{" "}
                entry to its <code className={mono}>mcpServers</code> instead.
              </>
            ),
            value: {
              label: "mcp.json",
              value: JSON.stringify(
                { mcpServers: { sidetrack: { url: mcp, headers: { Authorization: `Bearer ${key}` } } } },
                null,
                2,
              ),
            },
          },
          {
            text: (
              <>
                Save it, and check Sidetrack is switched on in Cursor&apos;s <b>Customize → MCPs</b>. Restart
                Cursor if it isn&apos;t listed.
              </>
            ),
          },
        ],
      };
  }
}

/**
 * Settings → Agents' one way in: pick the AI app someone already uses, make
 * a key for it if it needs one, and follow its steps, with this instance's
 * address and the key filled in; or pick Custom, to make an agent of their
 * own (`custom`, the form).
 */
export function ConnectClients({
  baseUrl,
  custom,
  lists,
  signIn,
}: {
  baseUrl: string;
  custom: React.ReactNode;
  /** The lists an app's own agent can be added to. */
  lists: JoinableList[];
  signIn: Record<OAuthAppName, SignInState>;
}) {
  // The app last picked stays put under Custom, and both panes stay
  // mounted, so a key shown once or a half-made agent survives switching.
  const [client, setClient] = useState<Client>("claude.ai");
  const [isCustom, setCustom] = useState(false);
  // A Your agents row's "Change" opens its app here (?app=claude.ai).
  // Keyed on the whole query, whose `at` changes on every click, so Change
  // reopens its app even after the picker has moved on.
  const params = useSearchParams();
  const asked = params.get("app");
  const [seen, setSeen] = useState<string | null>(null);
  if (params.toString() !== seen) {
    setSeen(params.toString());
    if (asked && CHOICES.some((c) => c.name === asked && c.name !== "Custom")) {
      setClient(asked as Client);
      setCustom(false);
    }
  }
  const choice: Choice = isCustom ? "Custom" : client;
  const mcp = `${baseUrl}/mcp`;

  return (
    <section aria-labelledby="add-agent" className="overflow-hidden rounded-lg border border-border">
      <div className="space-y-3 p-4">
        <div className="space-y-1">
          <h2 id="add-agent" className="text-sm font-medium">
            Add an agent
          </h2>
          <p className="text-sm text-muted-foreground">Pick the AI app you use, or Custom for one you built.</p>
        </div>
        <div role="group" aria-label="App" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {CHOICES.map(({ name, Mark }) => (
            <Button
              key={name}
              variant="outline"
              aria-pressed={name === choice}
              onClick={() => (name === "Custom" ? setCustom(true) : (setClient(name), setCustom(false)))}
              // On phones, two a row, with Custom, the odd one out, across both.
              className="h-auto flex-col gap-1.5 py-3 text-xs touch:h-auto touch:py-3 last:max-sm:col-span-2 aria-pressed:border-foreground/50 aria-pressed:bg-muted [&_svg]:size-5!"
            >
              <Mark />
              {name}
            </Button>
          ))}
        </div>
      </div>
      <div className="space-y-4 border-t border-border bg-muted/20 p-4">
        <div hidden={!isCustom}>
          <CustomSetup mcp={mcp} agentForm={custom} />
        </div>
        <div hidden={isCustom}>
          {signsIn(client) ? (
            <SignInSetup
              client={client}
              mcp={mcp}
              lists={lists}
              state={signIn[client]}
            />
          ) : (
            <ClientSetup client={client as KeyApp} mcp={mcp} lists={lists} />
          )}
        </div>
      </div>
    </section>
  );
}

type Reach = "you" | "agent";

/** "As you" or "As its own agent", the choice each app starts with. */
function ReachChoice({
  client,
  shownAs = client,
  value,
  locked,
  onChange,
}: {
  /** What the choice is for, as in "What Cursor can see". */
  client: string;
  /** What its changes show as, when it's its own agent. */
  shownAs?: string;
  value: Reach;
  locked: boolean;
  onChange: (reach: Reach) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={`What ${client} can see`}
      className="grid gap-2 sm:grid-cols-2"
      // Arrow keys move between the two, as radios do; Tab skips past them.
      onKeyDown={(e) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) || locked) return;
        e.preventDefault();
        const next = value === "you" ? "agent" : "you";
        onChange(next);
        e.currentTarget.querySelector<HTMLElement>(`[data-reach="${next}"]`)?.focus();
      }}
    >
      {(
        [
          ["you", "As you", "Every list you can open. Changes show as yours."],
          ["agent", "As its own agent", `Only the lists you add it to, one by one: never a whole Space. Changes show as ${shownAs}.`],
        ] as const
      ).map(([option, title, about]) => (
        <button
          key={option}
          type="button"
          role="radio"
          data-reach={option}
          tabIndex={value === option ? 0 : -1}
          aria-checked={value === option}
          aria-disabled={locked || undefined}
          onClick={() => !locked && onChange(option)}
          className="flex gap-2.5 rounded-md border border-border bg-background p-3 text-left transition outline-none not-aria-disabled:hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 aria-checked:border-foreground/50 aria-checked:bg-muted aria-disabled:cursor-default aria-disabled:not-aria-checked:opacity-50"
        >
          <span
            aria-hidden
            className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-foreground/40"
          >
            {value === option && <span className="size-2 rounded-full bg-foreground" />}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium">{title}</span>
            <span className="block text-xs text-muted-foreground">{about}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * Custom: anything else that speaks MCP, such as Amp or a script. As you, it
 * gets a named key that acts as the person, as the API keys page once made.
 * As its own agent, it's an agent of their own (`agentForm`, NewAgent), with
 * a delivery URL only if Sidetrack should send it work.
 */
function CustomSetup({ mcp, agentForm }: { mcp: string; agentForm: React.ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reach, setReach] = useState<Reach>("you");
  const [name, setName] = useState("");
  // The key made here, shown only now.
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  function onMakeKey() {
    const n = name.trim();
    if (!n || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const { plaintext } = await createApiKeyAction(n);
        setMade({ name: n, key: plaintext });
        setName("");
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(e instanceof Error ? e.message : "Couldn't make a key. Please try again.");
      }
    });
  }

  const choice = (
    <StepItem n={1} text={<>Choose what it can see.</>}>
      {/* Fixed once its key's made: the key is for one or the other. */}
      <ReachChoice client="it" shownAs="its name" value={reach} locked={!!made || pending} onChange={setReach} />
    </StepItem>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Anything else that speaks MCP, such as Amp, a script, or a server built with the Claude Agent SDK.
      </p>
      {/* Both stay mounted, so a half-made agent or a key shown once survives switching. */}
      <div hidden={reach !== "you"} className="space-y-4">
          <Steps>
            {choice}
            <StepItem
              n={2}
              text={
                made ? (
                  <Done>
                    Key made for {made.name} and filled in below. Copy it now, as it won&apos;t be shown again.
                  </Done>
                ) : (
                  <>Name it, and make its key.</>
                )
              }
            >
              {!made && (
                <>
                  {/* Held while it saves: dimmed, and edits ignored. */}
                  <form
                    action={onMakeKey}
                    aria-busy={pending || undefined}
                    className="flex gap-2 transition-opacity aria-busy:opacity-60"
                  >
                    <Input
                      value={name}
                      onChange={(e) => !pending && setName(e.target.value)}
                      aria-disabled={pending || undefined}
                      placeholder="Name, e.g. Amp"
                      aria-label="Key name"
                      autoComplete="off"
                      className="flex-1"
                    />
                    {/* aria-disabled while saving, not disabled, so focus stays put. */}
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!name.trim()}
                      aria-disabled={pending || undefined}
                      className="h-9 aria-disabled:opacity-50"
                    >
                      <PendingLabel pending={pending} icon={KeyRound} pendingLabel="Making key">
                        Make a key
                      </PendingLabel>
                    </Button>
                  </form>
                  {error && <p role="alert" className="text-destructive">{error}</p>}
                </>
              )}
            </StepItem>
            <StepItem n={3} text={<>Have it call Sidetrack at this URL, sending its key in this header.</>}>
              <Value owner="Custom" label="Server URL" value={mcp} />
              <Value owner="Custom" label="Header" value={`Authorization: Bearer ${made?.key ?? "sk_…"}`} ready={!!made} />
            </StepItem>
          </Steps>
          <Note>
            It acts as you, so what it does shows as yours, and it can&apos;t be given items. A client that can&apos;t
            send headers can add <code className={mono}>?key=</code> and the key to the URL instead.
          </Note>
      </div>
      <div hidden={reach !== "agent"} className="space-y-4">
          <Steps>
            {choice}
            <StepItem
              n={2}
              text={
                <>
                  Name it and pick its handle. Add a delivery URL only if Sidetrack should send it work; leave it
                  empty for one that just calls Sidetrack.
                </>
              }
            >
              {agentForm}
            </StepItem>
            <StepItem
              n={3}
              text={<>Copy its API key, and its signing secret if it has a delivery URL. They&apos;re shown only once.</>}
            />
            <StepItem
              n={4}
              text={
                <>
                  Have it call Sidetrack at this URL, with the header{" "}
                  <code className={mono}>Authorization: Bearer</code> and its key.
                </>
              }
            >
              <Value owner="Custom" label="Server URL" value={mcp} />
            </StepItem>
            <StepItem
              n={5}
              text={
                <>
                  If it has a delivery URL, have it check each request Sidetrack sends:{" "}
                  <code className={mono}>X-Sidetrack-Signature</code> is <code className={mono}>sha256=</code> and the
                  HMAC-SHA256, keyed by the signing secret, of <code className={mono}>X-Sidetrack-Timestamp</code>, a
                  dot and the body. Refuse a mismatch or a timestamp over five minutes old.
                </>
              }
            />
            <StepItem
              n={6}
              text={
                <>
                  Open it under Your agents and tick the lists it should work on. With a delivery URL, press{" "}
                  <b>Send test</b>.
                </>
              }
            />
          </Steps>
          <Note>It joins your own lists at once. On someone else&apos;s, their admin is asked first.</Note>
      </div>
    </div>
  );
}

/** Done, on a subtle green card; the tick sits on the first line, however many it wraps to. */
function Done({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex items-start gap-2 rounded-md border border-emerald-600/15 bg-emerald-600/[0.04] px-3 py-2 dark:border-emerald-400/15 dark:bg-emerald-400/[0.05]">
      <span className="flex h-5 shrink-0 items-center">
        <Check className="size-4 text-emerald-600 dark:text-emerald-400" />
      </span>
      <span>{children}</span>
    </span>
  );
}

/**
 * The steps for an app that signs in, claude.ai or ChatGPT. Which way it
 * acts is kept here, not in the app: as the person, or as an agent of its
 * own on the lists picked for it (createAppAgent), which /mcp serves it as
 * from its next call. So it's chosen before connecting, and can be changed
 * once connected without connecting again. Each change holds the pane.
 */
function SignInSetup({
  client,
  mcp,
  lists,
  state,
}: {
  client: OAuthAppName;
  mcp: string;
  lists: JoinableList[];
  state: SignInState;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  // Per app, kept while the page is open, as ClientSetup's are.
  const [reach, setReach] = useState<Partial<Record<OAuthAppName, Reach>>>({});
  const [picked, setPicked] = useState<Partial<Record<OAuthAppName, string[]>>>({});
  const [errors, setErrors] = useState<Partial<Record<OAuthAppName, string>>>({});
  const [saving, setSaving] = useState<OAuthAppName | null>(null);
  const pending = busy && saving === client;

  const saved: Reach = state.agent ? "agent" : "you";
  const as = reach[client] ?? saved;
  const chosen = picked[client] ?? [];
  const changing = as !== saved;
  // An agent on no list sees nothing, so it needs one before it's made.
  const canApply = as === "you" || chosen.length > 0;
  const { steps, note } = guide(client, mcp, "");

  function apply() {
    if (busy || !canApply) return;
    setErrors((e) => ({ ...e, [client]: undefined }));
    setSaving(client);
    startTransition(async () => {
      try {
        if (as === "agent") await createAppAgentAction(client, chosen);
        else await actAsYouAction(client);
        setReach((r) => ({ ...r, [client]: undefined }));
        setPicked((p) => ({ ...p, [client]: undefined }));
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setErrors((m) => ({ ...m, [client]: "Couldn't change what it can see. Please try again." }));
      }
    });
  }

  const agent = state.agent;
  const n = agent ? agent.on.length - agent.waiting.length : 0;
  const where = `on ${n} ${n === 1 ? "list" : "lists"}`;

  // Each tick saves on its own, as on the agent's row (saveAgentLists).
  function saveLists(ids: string[]) {
    if (busy || !agent) return;
    setErrors((e) => ({ ...e, [client]: undefined }));
    setSaving(client);
    startTransition(async () => {
      try {
        await saveAgentLists(agent.id, lists, agent.on, ids);
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setErrors((m) => ({ ...m, [client]: "Couldn't change its lists. Please try again." }));
      }
    });
  }
  // The saved agent's lists, once it's chosen and made.
  const savedLists = agent && !changing && (
    <>
      <ListPicker lists={lists} value={agent.on} waiting={agent.waiting} locked={pending} tall onChange={saveLists} />
      {errors[client] && <p role="alert" className="text-destructive">{errors[client]}</p>}
    </>
  );
  // What it takes to make the choice picked here the saved one.
  const change = changing && (
    <>
      {as === "agent" && (
        <>
          <ListPicker
            lists={lists}
            value={chosen}
            locked={pending}
            onChange={(ids) => setPicked((p) => ({ ...p, [client]: ids }))}
          />
          <PickedCount n={chosen.length} />
        </>
      )}
      {as === "you" && (
        <p className="text-xs text-muted-foreground">
          Its agent is deleted and comes off its lists. What it did stays, under its name.
        </p>
      )}
      {/* aria-disabled while saving, not disabled, so focus stays put. */}
      <Button size="sm" onClick={apply} aria-disabled={busy || !canApply || undefined} className="aria-disabled:opacity-50">
        <PendingLabel pending={pending} icon={as === "agent" ? Bot : undefined} pendingLabel="Saving">
          {as === "agent"
            ? state.connected
              ? "Switch to its own agent"
              : `Make ${client} an agent`
            : "Switch to acting as you"}
        </PendingLabel>
      </Button>
      {errors[client] && <p role="alert" className="text-destructive">{errors[client]}</p>}
    </>
  );

  if (state.connected) {
    return (
      <div aria-busy={pending || undefined} className="space-y-4 text-sm transition-opacity aria-busy:opacity-60">
        <Done>
          {client} is connected, acting{" "}
          {agent ? <>as its own agent {where}.</> : <>as you, on every list you can open.</>}
        </Done>
        <div className="space-y-2">
          <p>Change what {client} can see. It takes effect on its next request, with no need to connect again.</p>
          <ReachChoice client={client} value={as} locked={pending} onChange={(r) => setReach((m) => ({ ...m, [client]: r }))} />
        </div>
        {change && <div className="space-y-2">{change}</div>}
        {savedLists && (
          <div className="space-y-2">
            <p className="flex items-baseline justify-between text-xs">
              <span className="font-medium">Lists it can work on</span>
              <span className="text-muted-foreground tabular-nums">
                {n} of {lists.length}
              </span>
            </p>
            {savedLists}
          </div>
        )}
      </div>
    );
  }

  let i = 1;
  return (
    <div aria-busy={pending || undefined} className="space-y-4 transition-opacity aria-busy:opacity-60">
      <Steps>
        <StepItem n={i++} text={<>Choose what {client} can see.</>}>
          <ReachChoice client={client} value={as} locked={pending} onChange={(r) => setReach((m) => ({ ...m, [client]: r }))} />
        </StepItem>
        {changing && as === "agent" && (
          <StepItem n={i++} text={<>Pick the lists it can work on, and make it an agent.</>}>
            {change}
          </StepItem>
        )}
        {changing && as === "you" && (
          <StepItem n={i++} text={<>Switch it back to acting as you.</>}>
            {change}
          </StepItem>
        )}
        {savedLists && (
          <StepItem n={i++} text={<>Pick the lists it can work on. Each tick saves; connect it below and it works on these.</>}>
            {savedLists}
          </StepItem>
        )}
        {steps.map(({ text, value }) => (
          <StepItem key={i} n={i++} text={text}>
            {value && <Value owner={client} {...value} />}
          </StepItem>
        ))}
      </Steps>
      {note && <Note>{note}</Note>}
    </div>
  );
}

/**
 * The steps for an app that takes a key, Claude Code or Cursor. It first
 * chooses whose: the person's, or an agent's of its own, which sees only the
 * lists it's joined to (createAppAgent).
 */
function ClientSetup({ client, mcp, lists }: { client: KeyApp; mcp: string; lists: JoinableList[] }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  // Per app, kept while the page is open so connecting a second app doesn't
  // lose the first's: which way it connects, and the key made for it, which
  // is shown only now.
  const [reach, setReach] = useState<Partial<Record<KeyApp, Reach>>>({});
  const [made, setMade] = useState<Partial<Record<KeyApp, string>>>({});
  const [picked, setPicked] = useState<Partial<Record<KeyApp, string[]>>>({});
  const [errors, setErrors] = useState<Partial<Record<KeyApp, string>>>({});
  // Which app's key is being made, so its save shows on it alone.
  const [saving, setSaving] = useState<KeyApp | null>(null);
  const pending = busy && saving === client;
  const error = errors[client] ?? null;

  const key = made[client] ?? null;
  const as = reach[client] ?? "you";
  const chosen = picked[client] ?? [];
  // An agent on no list sees nothing, so it needs one before it's made.
  const canMake = as === "you" || chosen.length > 0;
  const { needsKey, steps, note } = guide(client, mcp, key ?? "sk_…");
  // Until the key's made, its values hold a placeholder, not worth copying.
  const ready = !needsKey || !!key;

  function onMakeKey() {
    if (busy || !canMake) return;
    setErrors((e) => ({ ...e, [client]: undefined }));
    setSaving(client);
    startTransition(async () => {
      try {
        const made =
          as === "agent" ? (await createAppAgentAction(client, chosen)).key : (await createAppKeyAction(client)).plaintext;
        // An app that takes a key always gets one back.
        if (made) setMade((m) => ({ ...m, [client]: made }));
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setErrors((m) => ({ ...m, [client]: e instanceof Error ? e.message : "Couldn't make a key. Please try again." }));
      }
    });
  }

  const agentSteps = needsKey && as === "agent" ? 1 : 0;
  const offset = needsKey ? 2 + agentSteps : 0;
  return (
    <div className="space-y-4">
      <Steps>
        {needsKey && (
          <StepItem n={1} text={<>Choose what {client} can see.</>}>
            {/* Fixed once the key's made: the key is for one or the other. */}
            <ReachChoice
              client={client}
              value={as}
              locked={!!key || pending}
              onChange={(r) => setReach((m) => ({ ...m, [client]: r }))}
            />
          </StepItem>
        )}
        {agentSteps > 0 && (
          <StepItem n={2} text={<>Pick the lists it can work on.</>}>
            <ListPicker
              lists={lists}
              value={chosen}
              locked={!!key || pending}
              onChange={(ids) => setPicked((p) => ({ ...p, [client]: ids }))}
            />
            {!key && <PickedCount n={chosen.length} />}
          </StepItem>
        )}
        {needsKey && (
          <StepItem
            n={2 + agentSteps}
            text={
              key ? (
                <Done>
                  {as === "agent"
                    ? `${client} is under Your agents, with its key filled in below.`
                    : "Key made and filled in below."}{" "}
                  Copy it now, as it won&apos;t be shown again.
                </Done>
              ) : as === "agent" ? (
                <>Make {client} an agent, with a key of its own.</>
              ) : (
                <>Make a key for {client}.</>
              )
            }
          >
            {!key && (
              <>
                {/* aria-disabled while saving, not disabled, so focus stays put. */}
                <Button
                  size="sm"
                  onClick={onMakeKey}
                  aria-disabled={busy || !canMake || undefined}
                  className="aria-disabled:opacity-50"
                >
                  <PendingLabel pending={pending} icon={as === "agent" ? Bot : KeyRound} pendingLabel={as === "agent" ? "Making agent" : "Making key"}>
                    {as === "agent" ? "Make agent" : "Make a key"}
                  </PendingLabel>
                </Button>
                {error && <p role="alert" className="text-destructive">{error}</p>}
              </>
            )}
          </StepItem>
        )}
        {steps.map(({ text, value }, i) => (
          <StepItem key={i} n={i + 1 + offset} text={text}>
            {value && <Value owner={client} {...value} ready={ready} />}
          </StepItem>
        ))}
      </Steps>
      {note && <Note>{note}</Note>}
      {agentSteps > 0 && (
        <Note>
          You can change its lists any time under Your agents. A list someone else runs asks its admin first.
        </Note>
      )}
    </div>
  );
}

/** How many lists are picked, under the checklist. */
function PickedCount({ n }: { n: number }) {
  return (
    <p className="text-xs text-muted-foreground">
      {n === 0 ? "Pick at least one: an agent on no lists sees nothing." : `${n} ${n === 1 ? "list" : "lists"} picked.`}
    </p>
  );
}

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="space-y-4">{children}</ol>;
}

/** A numbered step: what to do, then anything to do it with. */
function StepItem({ n, text, children }: { n: number; text: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-sm">
      {/* The list's own order says the number to screen readers. */}
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-background text-xs font-medium tabular-nums text-muted-foreground"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5">
        <p>{text}</p>
        {children}
      </div>
    </li>
  );
}

/** A value to paste, with Copy beside it once it's real (`ready`). */
function Value({ owner, label, value, ready = true }: { owner: string; label: string; value: string; ready?: boolean }) {
  return (
    <div className="relative">
      <pre
        aria-label={`${owner} ${label}`}
        className="overflow-x-auto rounded-md border border-border bg-background py-2 pr-11 pl-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all data-[waiting]:text-muted-foreground"
        data-waiting={ready ? undefined : ""}
      >
        {value}
      </pre>
      {ready && (
        <CopyButton
          value={value}
          variant="ghost"
          size="icon-sm"
          aria-label={`Copy ${label}`}
          className="absolute top-1 right-1"
        />
      )}
    </div>
  );
}

/** What's worth knowing, but isn't a step: plans, other apps, who's asked. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex gap-2 text-xs text-muted-foreground">
      <Info className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
