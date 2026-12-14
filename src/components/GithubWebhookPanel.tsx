"use client";

import { ArrowUpRight, Plus, Webhook } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addGithubWebhookSecretAction,
  removeGithubWebhookAction,
  removeGithubWebhookSecretAction,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import type { GithubWebhookView } from "@/core/github";
import { GitHubMark } from "./GitHubMark";
import { RelativeTime } from "./RelativeTime";
import { ARMED_BUTTON, useTapToConfirm } from "./use-tap-to-confirm";
import { RowList } from "@/components/ui/row-list";
import { SettingsRow, SettingsSection } from "@/components/ui/settings-section";

/** A labelled value to paste into GitHub's form, with a copy button. */
function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded border bg-background px-2 py-1.5 font-mono text-xs select-all">
          {value}
        </code>
        <CopyButton value={value} aria-label={`Copy ${label.toLowerCase()}`} />
      </div>
    </div>
  );
}

export function GithubWebhookPanel({
  webhook,
  payloadUrl,
  repos,
}: {
  webhook: GithubWebhookView | null;
  payloadUrl: string | null;
  /** `owner/repo`s the board already has PRs from, to link straight to. */
  repos: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Which action the transition is running, so only its button shows it:
  // "add", "remove" (the webhook), or the id of the secret being removed.
  const [busy, setBusy] = useState<string | null>(null);
  const tap = useTapToConfirm();
  const [name, setName] = useState("");
  // Shown once, right after adding it, like a new API key.
  const [created, setCreated] = useState<{ id: string; name: string; secret: string } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  function run(op: string, action: () => Promise<void>) {
    setError(null);
    setBusy(op);
    startTransition(async () => {
      try {
        await action();
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    });
  }
  function add(formData: FormData) {
    const raw = String(formData.get("name") ?? "").trim();
    if (!raw) return;
    run("add", async () => {
      const { id, secret } = await addGithubWebhookSecretAction(raw);
      setCreated({ id, name: raw, secret });
      setName("");
    });
  }
  const removeSecret = (id: string) =>
    run(id, async () => {
      await removeGithubWebhookSecretAction(id);
      // Stop showing a secret that no longer works.
      setCreated((c) => (c?.id === id ? null : c));
    });
  const remove = () =>
    run("remove", async () => {
      await removeGithubWebhookAction();
      setCreated(null);
    });

  const addForm = (
    <form action={add} className="flex gap-2">
      <Input
        name="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={`Secret name, e.g. ${repos[0] ?? "owner/repo"}`}
        aria-label="Secret name"
        className="flex-1"
        autoComplete="off"
      />
      <Button type="submit" size="sm" className="h-8" disabled={pending || !name.trim()}>
        <PendingLabel pending={pending && busy === "add"} icon={webhook ? Plus : Webhook} pendingLabel={webhook ? "Adding secret" : "Setting up webhook"}>
          {webhook ? "Add secret" : "Set up webhook"}
        </PendingLabel>
      </Button>
    </form>
  );

  if (!webhook || !payloadUrl) {
    return (
      <SettingsSection title="Set up">
        <RowList>
        <SettingsRow>
        <p className="text-sm text-muted-foreground">
          Name a first secret, say for the repository it&apos;s for, to get a
          payload URL and secret. Then add them to a repository under Settings →
          Webhooks on GitHub.
        </p>
        {addForm}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </SettingsRow>
        </RowList>
      </SettingsSection>
    );
  }

  return (
    <div className="space-y-8">
      <SettingsSection title="Add it to a repository">
        <RowList>
        <SettingsRow>
        <p className="text-sm text-muted-foreground">
          On GitHub, open the repository&apos;s Settings → Webhooks → Add webhook,
          and fill it in as below. Under &ldquo;Which events&rdquo;, pick &ldquo;Let me
          select individual events&rdquo;, tick Pull requests, and untick Pushes,
          which GitHub leaves ticked. One webhook works for any number of
          repositories.
        </p>
        {repos.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              Add webhook for a repository you&apos;ve linked PRs from
            </p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {repos.map((repo) => (
                <li key={repo}>
                  <a
                    href={`https://github.com/${repo}/settings/hooks/new`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 text-sm text-neutral-500 transition hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-100"
                  >
                    <GitHubMark className="size-3.5 shrink-0" />
                    {repo}
                    <ArrowUpRight className="size-3.5 shrink-0" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <CopyField label="Payload URL" value={payloadUrl} />
        <CopyField label="Content type" value="application/json" />
        {created ? (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
            <CopyField label={`Secret: ${created.name}`} value={created.secret} />
            <p className="text-xs text-muted-foreground">
              Copy it now; it won&apos;t be shown again.
            </p>
            <Button variant="ghost" size="sm" onClick={() => setCreated(null)}>
              I&apos;ve copied it
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Secret: one of the secrets below, shown when you added it. Lost it?
            Add a new one and paste that into GitHub instead.
          </p>
        )}
        </SettingsRow>
        </RowList>
      </SettingsSection>

      <SettingsSection title="Secrets">
        <p className="text-sm text-muted-foreground">
          GitHub&apos;s deliveries are accepted when signed with any of these. Give
          each repository its own, or rotate one by adding a new secret, pasting
          it into GitHub, then removing the old one.
        </p>
        {webhook.secrets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No secrets: deliveries are refused until you add one.
          </p>
        ) : (
          <RowList>
            {webhook.secrets.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Created <RelativeTime ts={s.createdAt} /> · last delivery <RelativeTime ts={s.lastDeliveryAt} />
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={pending}
                  onClick={() => tap.confirm(() => removeSecret(s.id), s.id)}
                  className={tap.isArmed(s.id) ? ARMED_BUTTON : undefined}
                >
                  <PendingLabel pending={pending && busy === s.id} pendingLabel="Removing">
                    {tap.isArmed(s.id) ? "Confirm?" : "Remove"}
                  </PendingLabel>
                </Button>
              </li>
            ))}
          </RowList>
        )}
        {addForm}
      </SettingsSection>

      <section className="space-y-3">
        <Button
          variant="destructive"
          size="sm"
          disabled={pending}
          onClick={() => tap.confirm(remove, "remove")}
          className={tap.isArmed("remove") ? ARMED_BUTTON : undefined}
        >
          <PendingLabel pending={pending && busy === "remove"} pendingLabel="Removing webhook">
            {tap.isArmed("remove") ? "Confirm remove?" : "Remove webhook"}
          </PendingLabel>
        </Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </section>
    </div>
  );
}
