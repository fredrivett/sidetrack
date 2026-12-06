"use client";

import {
  Archive,
  Sunrise,
  CircleCheck,
  Circle,
  Columns3,
  History,
  Keyboard,
  ListPlus,
  Rewind,
  Plus,
  ScanEye,
  Send,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { BoardItem } from "@/core/boardItems";
import { formatItemRef } from "@/lib/itemRef";
import { matcher, searchable, type Searchable } from "@/lib/search";
import { setTheme, THEMES, type Theme } from "@/lib/theme";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import type { BoardView, ProjectView } from "./Kanban";
import { ProjectIcon } from "./ProjectIcon";
import { useReactScan } from "./ReactScan";
import { SETTINGS_PAGES } from "./settings-pages";
import { THEME_OPTIONS, useTheme } from "./use-theme";

/**
 * ⌘K palette: matches commands, settings, the board's lists, and their items.
 * Items only show once there's a query, so the empty palette stays a short
 * list of commands and lists rather than every item on the board.
 */
export function CommandPalette({
  open,
  onOpenChange,
  lists,
  itemsByProject,
  onNewItem,
  onNewList,
  onSwitchView,
  onShowActivity,
  onShowShortcuts,
  onOpenList,
  onOpenItem,
  onSearch,
  admin = false,
  feedbackEnabled = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The lists on the board, in board order; archived lists stay out. */
  lists: ProjectView[];
  itemsByProject: Record<string, BoardItem[]>;
  /** Left out while there's no list to add an item to. */
  onNewItem?: () => void;
  onNewList: () => void;
  onSwitchView: (view: BoardView) => void;
  onShowActivity: () => void;
  onShowShortcuts: () => void;
  onOpenList: (projectId: string) => void;
  onOpenItem: (item: BoardItem) => void;
  /**
   * The search as typed, after a pause, so the board can fetch finished items
   * it hasn't loaded that match it (into `itemsByProject`).
   */
  onSearch: (search: string) => void;
  /** Whether the viewer is in ADMIN_USER_IDS: adds the Admin tools. */
  admin?: boolean;
  /** Whether this deployment takes feedback, which render reports are sent as. */
  feedbackEnabled?: boolean;
}) {
  const router = useRouter();
  const scan = useReactScan();
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const visibleHeight = useSyncExternalStore(
    subscribeVisualViewport,
    visualViewportHeight,
    () => undefined,
  );

  // Close first, then act, so a dialog the action opens isn't stacked under
  // the closing palette.
  function run(action: () => void) {
    onOpenChange(false);
    action();
  }

  const theme = useTheme();
  const commands: Command[] = [
    ...(onNewItem
      ? [
          {
            label: "New item",
            icon: <Plus />,
            shortcut: "C",
            keywords: ["add", "create", "task", "todo"],
            action: onNewItem,
          },
        ]
      : []),
    { label: "New list", icon: <ListPlus />, shortcut: "⇧C", keywords: ["add", "create", "project"], action: onNewList },
    {
      label: "Go to Brief",
      icon: <Sunrise />,
      shortcut: "1",
      keywords: ["today", "view"],
      action: () => onSwitchView("brief"),
    },
    {
      label: "Go to Board",
      icon: <Columns3 />,
      shortcut: "2",
      keywords: ["kanban", "lists", "view"],
      action: () => onSwitchView("board"),
    },
    {
      label: "Go to Rewind",
      icon: <Rewind />,
      shortcut: "4",
      keywords: ["done", "completed", "finished", "history", "view"],
      action: () => onSwitchView("rewind"),
    },
    { label: "Go to Archived", icon: <Archive />, keywords: ["lists", "view"], action: () => onSwitchView("archived") },
    { label: "Show activity", icon: <History />, keywords: ["history", "audit", "log", "changes"], action: onShowActivity },
    {
      label: "Keyboard shortcuts",
      icon: <Keyboard />,
      shortcut: "?",
      keywords: ["help", "keys", "hotkeys"],
      action: onShowShortcuts,
    },
    // The account menu's Theme, ticking the one in use. "Toggle" finds
    // both modes, whichever the board is in.
    ...THEMES.map((value) => {
      const { label, Icon } = THEME_OPTIONS[value];
      return {
        label: `${label} theme`,
        icon: <Icon />,
        keywords: ["theme", "appearance", "mode", "colour", "color", ...THEME_KEYWORDS[value]],
        checked: theme === value,
        action: () => setTheme(value),
      };
    }),
    ...(admin
      ? [
          {
            label: scan.on ? "Turn off React Scan" : "Turn on React Scan",
            icon: <ScanEye />,
            action: scan.toggle,
          },
          ...(scan.on && feedbackEnabled
            ? [
                {
                  label: "Send render report",
                  icon: <Send />,
                  keywords: ["React Scan"],
                  action: () => void scan.send(),
                },
              ]
            : []),
        ]
      : []),
  ];
  const settings: Command[] = SETTINGS_PAGES.map(({ href, label, Icon, about, keywords = [] }) => ({
    label,
    icon: <Icon />,
    keywords: [about, ...keywords],
    action: () => router.push(href),
  }));

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} escapeClosesFromFields>
      {/* A bottom sheet on phones, swiped down to close; a modal a quarter
          of the way down on desktop. */}
      <ResponsiveDialogContent
        initialFocus={searchRef}
        className="overflow-hidden data-[slot=dialog-content]:top-1/4 data-[slot=dialog-content]:translate-y-0"
      >
        <ResponsiveDialogTitle className="sr-only">Command palette</ResponsiveDialogTitle>
        <ResponsiveDialogDescription className="sr-only">
          Search commands, settings, lists and items
        </ResponsiveDialogDescription>
        {/* In the sheet, the palette is no taller than what's visible, less
            2.5rem of backdrop above it and the 0.75rem swipe handle. The
            sheet's keyboard inset lifts its bottom above the keyboard, but
            iOS also pans the page to reveal the search field, which is
            focused while the sheet is still sliding in from below; without
            this cap the sheet keeps its full height and the pan pushes its
            top, search field and all, off the screen. */}
        <SearchCommand
          className="min-h-0 flex-1 bg-transparent in-data-[slot=drawer-content]:max-h-[calc(var(--visible-height)-3.25rem)] in-data-[slot=drawer-content]:pb-2"
          style={
            visibleHeight === undefined
              ? undefined
              : ({ "--visible-height": `${visibleHeight}px` } as CSSProperties)
          }
        >
          {(search, setSearch) => (
            <>
              <CommandInput
                ref={searchRef}
                value={search}
                onValueChange={setSearch}
                placeholder="Search commands, lists, items…"
              />
              <ReportSearch search={search} onSearch={onSearch} />
              <ScrollToTop search={search} list={listRef} />
              {/* In the sheet the list takes whatever height the sheet has left,
                  which already sits above the on-screen keyboard. */}
              <CommandList
                ref={listRef}
                className="max-h-[min(24rem,60dvh)] in-data-[slot=drawer-content]:max-h-none in-data-[slot=drawer-content]:min-h-0 in-data-[slot=drawer-content]:flex-1"
              >
                <CommandEmpty>No matches.</CommandEmpty>
                <Results
                  search={search}
                  commands={commands}
                  settings={settings}
                  lists={lists}
                  itemsByProject={itemsByProject}
                  onCommand={(c) => run(c.action)}
                  onOpenList={(list) => run(() => onOpenList(list.id))}
                  onOpenItem={(item) => run(() => onOpenItem(item))}
                />
              </CommandList>
              {/* Keyboard hints; phones have no keyboard to hint at. */}
              <div className="flex items-center justify-end gap-3 border-t px-2 pt-2 pb-1 text-xs text-muted-foreground in-data-[slot=drawer-content]:hidden">
                <span className="flex items-center gap-1">
                  <Kbd>↑</Kbd>
                  <Kbd>↓</Kbd>
                  to move
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>↵</Kbd>
                  to open
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>esc</Kbd>
                  to close
                </span>
              </div>
            </>
          )}
        </SearchCommand>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

/** How much of the page is visible: less the on-screen keyboard while it's
 * open, as iOS lays the keyboard over the page without resizing it. */
function visualViewportHeight() {
  return window.visualViewport?.height ?? window.innerHeight;
}

function subscribeVisualViewport(onChange: () => void) {
  const vv = window.visualViewport;
  vv?.addEventListener("resize", onChange);
  return () => vv?.removeEventListener("resize", onChange);
}

/**
 * cmdk's root, with the search kept here rather than by cmdk, which matches
 * nothing itself: `Results` works out the options from it as it's typed, so
 * they're in place, best first, by the time cmdk picks the first to
 * highlight. Inside
 * the dialog, so it unmounts with it and every way of closing (Esc, ⌘K, a
 * swipe, a pick) clears the search.
 */
function SearchCommand({
  children,
  ...props
}: Omit<ComponentProps<typeof Command>, "children"> & {
  children: (search: string, setSearch: (search: string) => void) => ReactNode;
}) {
  const [search, setSearch] = useState("");
  return (
    <Command shouldFilter={false} {...props}>
      {children(search, setSearch)}
    </Command>
  );
}

/** Passes the search up once typing pauses. */
function ReportSearch({ search, onSearch }: { search: string; onSearch: (search: string) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onSearch(search), 200);
    return () => clearTimeout(timer);
  }, [search, onSearch]);
  return null;
}

/**
 * Scrolls the list to the top, where the best match is, as the search
 * changes. cmdk scrolls its highlight into view itself, but before it
 * re-renders the new one, so it scrolls to the option highlighted before,
 * which a search can move far down (a group ranking above it now), so this
 * runs after it, before the next paint.
 */
function ScrollToTop({ search, list }: { search: string; list: RefObject<HTMLDivElement | null> }) {
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (list.current) list.current.scrollTop = 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [search, list]);
  return null;
}

/** How many items the palette shows for a search, best first. */
const ITEM_RESULTS = 30;

/** More words each theme command is found by. */
const THEME_KEYWORDS: Record<Theme, string[]> = {
  system: ["auto", "device", "os"],
  light: ["day", "toggle"],
  dark: ["night", "toggle"],
};

type Command = {
  label: string;
  icon: ReactNode;
  shortcut?: string;
  /** More words it's found by. */
  keywords?: string[];
  /** Ticked, as the theme in use is. */
  checked?: boolean;
  action: () => void;
};

/** The best `limit` of `entries` for the search, best first, ties in order. */
function best<T>(search: string, entries: { entry: T; match: Searchable }[], limit = Infinity) {
  const score = matcher(search);
  return entries
    .map(({ entry, match }) => ({ entry, score: score(match) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Each item as prepared for matching, kept while it and its list's name stay
 * the same (a save normally hands over a new item, but a rename must never
 * keep matching the old title): preparing every item on a big board took longer than matching
 * them, and the board hands over new lists whenever it re-renders. */
const itemMatches = new WeakMap<BoardItem, { key: string; match: Searchable }>();

function itemMatch(item: BoardItem, ref: string, listName: string): Searchable {
  const key = `${item.title}\n${ref}\n${listName}`;
  const had = itemMatches.get(item);
  if (had?.key === key) return had.match;
  // The ref lets "SID-12" find its item.
  const match = searchable([item.title, ref], [listName]);
  itemMatches.set(item, { key, match });
  return match;
}

/**
 * The palette's options, matched here rather than by cmdk (`shouldFilter`
 * off): cmdk scored every option with a fuzzy match that cost a lot a key
 * on a big board, and moved each one in the page to sort them. Without a
 * search, the commands, settings and lists, in order; with one, only what
 * matches, best first, the group with the best match on top so Enter opens
 * it. Items only show with a search, and only the best of them.
 */
function Results({
  search,
  commands,
  settings,
  lists,
  itemsByProject,
  onCommand,
  onOpenList,
  onOpenItem,
}: {
  search: string;
  commands: Command[];
  settings: Command[];
  lists: ProjectView[];
  itemsByProject: Record<string, BoardItem[]>;
  onCommand: (command: Command) => void;
  onOpenList: (list: ProjectView) => void;
  onOpenItem: (item: BoardItem) => void;
}) {
  const items = lists.flatMap((list) =>
    (itemsByProject[list.id] ?? []).map((item) => {
      const ref = formatItemRef(list.refPrefix, item.number);
      return { entry: { item, list, ref }, match: itemMatch(item, ref, list.name) };
    }),
  );
  const titleOf = new Map(items.map(({ entry: { item } }) => [item.id, item.title]));

  const query = search.trim();
  /** A group's options: every entry without a search, else its matches. */
  function group<T>(
    heading: string,
    entries: { entry: T; match: Searchable }[],
    render: (entry: T) => ReactNode,
    limit?: number,
  ) {
    const results = query ? best(query, entries, limit) : entries.map(({ entry }) => ({ entry, score: 0 }));
    return { heading, top: results[0]?.score ?? 0, options: results.map(({ entry }) => render(entry)) };
  }
  const groups = [
    group(
      "Commands",
      commands.map((c) => ({ entry: c, match: searchable([c.label], c.keywords) })),
      (c) => (
        <CommandItem key={c.label} value={`command ${c.label}`} data-checked={c.checked} onSelect={() => onCommand(c)}>
          {c.icon}
          {c.label}
          {/* Key hints mean nothing on a phone. */}
          {c.shortcut && (
            <CommandShortcut className="in-data-[slot=drawer-content]:hidden">{c.shortcut}</CommandShortcut>
          )}
        </CommandItem>
      ),
    ),
    group(
      "Settings",
      // Found by "settings" as if it were in their names, so typing it
      // lists them ahead of items that mention settings.
      settings.map((c) => ({ entry: c, match: searchable([c.label, "Settings"], c.keywords) })),
      (c) => (
        <CommandItem key={c.label} value={`settings ${c.label}`} onSelect={() => onCommand(c)}>
          {c.icon}
          {c.label}
        </CommandItem>
      ),
    ),
    group(
      "Lists",
      lists.map((list) => ({ entry: list, match: searchable([list.name], [list.refPrefix]) })),
      (list) => (
        <CommandItem key={list.id} value={`list ${list.id}`} onSelect={() => onOpenList(list)}>
          <ProjectIcon icon={list.icon} homepageUrl={list.homepageUrl} name={list.name} size={16} />
          <span className="truncate">{list.name}</span>
        </CommandItem>
      ),
    ),
    group(
      "Items",
      query ? items : [],
      ({ item, list, ref }) => {
        const parent = item.parentId ? titleOf.get(item.parentId) : undefined;
        return (
          <CommandItem key={item.id} value={`item ${item.id}`} data-item-ref={ref} onSelect={() => onOpenItem(item)}>
            {item.completedAt ? (
              <CircleCheck className="text-muted-foreground" />
            ) : (
              <Circle className="text-muted-foreground" />
            )}
            <span className="flex min-w-0 flex-col">
              <span className={`truncate ${item.completedAt ? "text-muted-foreground line-through" : ""}`}>
                {item.title}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {[list.name, parent].filter(Boolean).join(" › ")}
              </span>
            </span>
            <CommandShortcut className="tracking-normal">{ref}</CommandShortcut>
          </CommandItem>
        );
      },
      ITEM_RESULTS,
    ),
  ];
  // The group with the best match first (a stable sort: in order without a
  // search).
  return groups
    .filter((g) => g.options.length > 0)
    .sort((a, b) => b.top - a.top)
    .map((g) => (
      <CommandGroup key={g.heading} heading={g.heading}>
        {g.options}
      </CommandGroup>
    ));
}
