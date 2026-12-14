"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useState, useTransition } from "react";
import { setNotificationLevelAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { NotificationLevel } from "@/core/schema";
import { LEVELS, levelLabel } from "./notification-levels";
import { RowList } from "@/components/ui/row-list";
import { SettingsSection } from "@/components/ui/settings-section";

/**
 * How much the viewer hears: their level for everything, and the Spaces and
 * lists they've set apart from it, set from those menus and reset here.
 */
// Due reminders' own choices, stored as levels for the "reminders" scope.
const REMINDERS: Array<{ level: NotificationLevel; label: string; hint: string }> = [
  { level: "all", label: "Notify me", hint: "At 8am: what's due that day, and what's still open from yesterday." },
  { level: "default", label: "Inbox only", hint: "At 8am, in your inbox, without a notification." },
  { level: "mine", label: "Off", hint: "No due reminders." },
];

// What isn't a person's doing has its own choices, stored as levels for
// the "agents" scope.
const AGENTS: Array<{ level: NotificationLevel; label: string; hint: string }> = [
  { level: "all", label: "Same as people", hint: "Notified like people's activity." },
  { level: "default", label: "Inbox only", hint: "Waits in your inbox. What's for you still notifies." },
  { level: "mine", label: "Only for me", hint: "Only when they assign or mention you." },
];

// Mention emails are on or off, stored as levels for the "email" scope.
const EMAIL: Array<{ level: NotificationLevel; label: string; hint: string }> = [
  { level: "all", label: "Email me", hint: "An email when someone mentions you in a comment." },
  { level: "mine", label: "Off", hint: "No emails when you're mentioned. You're still notified here." },
];

export function NotificationLevelsPanel({
  level,
  reminders,
  agents,
  email,
  overrides,
}: {
  /** Their level for everything. */
  level: NotificationLevel;
  /** How they hear due reminders. */
  reminders: NotificationLevel;
  /** How they hear what other people's agents, GitHub and Sidetrack do. */
  agents: NotificationLevel;
  /** Whether they're emailed when mentioned: "all" or "mine" (off). */
  email: NotificationLevel;
  /** Spaces and lists with a level of their own. */
  overrides: Array<{ scope: string; name: string; kind: "Space" | "List"; level: NotificationLevel }>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Settings panels hold while saving and report failures inline.
  function save(scope: string, next: NotificationLevel | null) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        await setNotificationLevelAction(scope, next);
        router.refresh();
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        setError("Couldn't change your notifications. Please try again.");
      }
    });
  }

  const rows: Array<{
    scope: string;
    title: string;
    value: NotificationLevel;
    options: typeof LEVELS;
    about?: string;
  }> = [
    { scope: "all", title: "Activity on your lists", value: level, options: LEVELS },
    {
      scope: "agents",
      title: "Activity by agents",
      value: agents,
      options: AGENTS,
      about:
        "Other people's agents, GitHub and Sidetrack itself. Your own agents notify you only when they finish or something's for you.",
    },
    { scope: "reminders", title: "Due reminders", value: reminders, options: REMINDERS },
    { scope: "email", title: "Mention emails", value: email, options: EMAIL },
  ];

  return (
    <div className="space-y-8 aria-disabled:opacity-60" aria-disabled={pending || undefined}>
    <SettingsSection title="What you hear about">
      <RowList>
        {rows.map((r) => (
          <li key={r.scope} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-medium">{r.title}</p>
              <p className="text-xs text-muted-foreground">
                {r.options.find((o) => o.level === r.value)?.hint}
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={r.title}
                aria-disabled={pending || undefined}
                className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-sm transition hover:bg-accent aria-disabled:pointer-events-none"
              >
                {r.options.find((o) => o.level === r.value)?.label}
                <ChevronDown className="size-4 opacity-50" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                {r.about && (
                  <p className="px-1.5 pt-1 pb-2 text-xs text-muted-foreground">{r.about}</p>
                )}
                <DropdownMenuRadioGroup
                  value={r.value}
                  onValueChange={(next: string) =>
                    next !== r.value && save(r.scope, next as NotificationLevel)
                  }
                >
                  {r.options.map((o) => (
                    <DropdownMenuRadioItem key={o.level} value={o.level} closeOnClick>
                      <span className="space-y-0.5">
                        <span className="block">{o.label}</span>
                        <span className="block text-xs text-muted-foreground">{o.hint}</span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </RowList>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

    </SettingsSection>

      {overrides.length > 0 && (
        <SettingsSection title="Set apart" count={overrides.length}>
          <RowList>
            {overrides.map((o) => (
              <li key={o.scope} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{o.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {o.kind} · {levelLabel(o.level)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => save(o.scope, null)}
                  aria-label={`Reset ${o.name}`}
                >
                  Reset
                </Button>
              </li>
            ))}
          </RowList>
        </SettingsSection>
      )}

      <p className="-mt-6 px-1 text-xs text-muted-foreground">
        Set a Space or list apart in its ⋯ menu, under Notifications.
      </p>
    </div>
  );
}
