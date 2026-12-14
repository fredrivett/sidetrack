"use client";

import { User } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { JoinableList } from "./AgentsPanel";
import { ProjectIcon, SpaceIcon } from "./ProjectIcon";

/**
 * The lists an agent is on, or will be, grouped as PlacePicker groups
 * them: Personal first, then each Space, under its icon. A row names what the
 * agent gets there only when it isn't the usual edit, or its admin is asked.
 * "Select all" covers the lists a Space has now; an agent joins lists, never
 * a Space.
 */
export function ListPicker({
  lists,
  value,
  waiting = [],
  locked,
  tall = false,
  onChange,
}: {
  lists: JoinableList[];
  value: string[];
  /** Picked lists whose admin hasn't answered yet. */
  waiting?: string[];
  locked: boolean;
  /** Every list shown, where nothing below it needs to stay in view (an agent's row). */
  tall?: boolean;
  onChange: (ids: string[]) => void;
}) {
  if (lists.length === 0) return <p className="text-muted-foreground">You have no lists to add it to yet.</p>;
  const groups = new Map<string, { space: JoinableList["space"]; lists: JoinableList[] }>();
  for (const l of lists) {
    const key = l.space?.id ?? "";
    groups.set(key, { space: l.space, lists: [...(groups.get(key)?.lists ?? []), l] });
  }
  const ordered = [...groups.values()].sort((a, b) =>
    !a.space ? -1 : !b.space ? 1 : a.space.name.localeCompare(b.space.name),
  );
  // Without Spaces, the lists are one group with nothing to head it.
  const flat = ordered.length === 1 && !ordered[0].space;
  const set = (ids: string[]) => !locked && onChange(ids);

  return (
    <div
      aria-disabled={locked || undefined}
      className={`space-y-3 rounded-lg border border-border bg-background p-1.5 aria-disabled:opacity-60 ${
        // Otherwise scrolls past about eight, so a long board doesn't push the steps away.
        tall ? "" : "max-h-80 overflow-y-auto"
      }`}
    >
      {ordered.map(({ space, lists: items }) => {
        const name = space?.name ?? "Personal";
        const all = items.every((l) => value.includes(l.id));
        return (
          <section key={space?.id ?? "personal"} aria-label={flat ? "Lists" : name}>
            {!flat && (
              <div className="flex items-center gap-2.5 px-2 pt-1.5 pb-1 text-sm font-medium">
                {/* As wide as the ticks below, so its icon centres on them and its name lines up with theirs. */}
                <span className="flex w-4 shrink-0 justify-center">
                  {space ? <SpaceIcon space={space} size={18} /> : <User aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {items.length > 1 && (
                  <button
                    type="button"
                    aria-disabled={locked || undefined}
                    aria-label={`${all ? "Clear" : "Select all"} in ${name}`}
                    onClick={() =>
                      set(
                        all
                          ? value.filter((id) => !items.some((l) => l.id === id))
                          : [...new Set([...value, ...items.map((l) => l.id)])],
                      )
                    }
                    className="rounded px-1 text-xs font-normal text-muted-foreground outline-none not-aria-disabled:hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {all ? "Clear" : "Select all"}
                  </button>
                )}
              </div>
            )}
            <ul className="space-y-0.5">
              {items.map((l) => {
                const on = value.includes(l.id);
                const limit = l.access === "comment" ? "Can comment" : l.access === "view" ? "Can view" : null;
                const hint = waiting.includes(l.id)
                  ? "waiting for its admin"
                  : [limit, l.admin ? null : "asks its admin"].filter(Boolean).join(", ");
                return (
                  <li
                    key={l.id}
                    data-on={on || undefined}
                    className="rounded-md data-on:bg-muted not-data-on:hover:bg-muted/50"
                  >
                    <label className={`flex min-h-9 items-center gap-2.5 px-2 text-sm ${locked ? "" : "cursor-pointer"}`}>
                      <Checkbox
                        checked={on}
                        onCheckedChange={(checked) => set(checked ? [...value, l.id] : value.filter((id) => id !== l.id))}
                        aria-disabled={locked || undefined}
                        aria-label={l.name}
                      />
                      <ProjectIcon icon={l.icon} homepageUrl={l.homepageUrl} name={l.name} size={16} />
                      <span className="min-w-0 flex-1 truncate">{l.name}</span>
                      {hint && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {hint.charAt(0).toUpperCase() + hint.slice(1)}
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** How many lists are picked, under the checklist while an agent is being made. */
export function PickedCount({ n }: { n: number }) {
  return (
    <p className="text-xs text-muted-foreground">
      {n === 0 ? "Pick at least one: an agent on no lists sees nothing." : `${n} ${n === 1 ? "list" : "lists"} picked.`}
    </p>
  );
}
