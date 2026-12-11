"use client";

import { Archive, Bug, ChartColumn, Check, CircleUserRound, History, ListFilter, LogOut, Megaphone, MessageSquarePlus, ScanEye, Send, Settings, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { type Ref, useTransition } from "react";
import { useCopy } from "@/components/ui/use-copy";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AGENTS_PAGE, NOTIFICATIONS_PAGE, SETTINGS_MENU, type SettingsPage } from "@/components/settings-pages";
import { assigneeName, UserAvatar, type AvatarUser } from "@/components/UserAvatar";
import { signOut } from "@/auth/client";
import { PostsMenuItems, useUnseenPosts } from "./PostCard";
import { useReactScan } from "./ReactScan";
import { forgetDrafts } from "./use-draft";
import { RELEASE } from "@/lib/release";
import { parseTheme, setTheme, THEMES } from "@/lib/theme";
import { THEME_OPTIONS, useTheme } from "@/components/use-theme";
import { PendingLabel } from "@/components/ui/pending-label";


/**
 * The avatar's menu: who's signed in; Agents and People (inviting people
 * to places, or a friend to Sidetrack); Settings (its pages beside it),
 * Notifications and Theme; Activity and Archived lists; sign out and the build. On phones, where
 * the header has no room for their button, it leads with What's new while
 * there are posts the viewer hasn't read, and the avatar carries their dot,
 * then Filter, where the board's filters apply, whose count the avatar
 * carries while any are on, then Send feedback, where it's taken.
 */
export function UserMenu({
  ref,
  user,
  archivedCount,
  onShowArchived,
  onShowActivity,
  onTry,
  onInvite,
  admin = false,
  feedbackEnabled = false,
  filter,
  onFeedback,
}: {
  /** The avatar button, which the filter menu opens beside on phones. */
  ref?: Ref<HTMLButtonElement>;
  user: AvatarUser | null;
  /** How many lists are archived, for the Archived lists item. */
  archivedCount: number;
  /** Opens the Archived lists view. */
  onShowArchived: () => void;
  /** Opens Activity for the whole board. */
  onShowActivity: () => void;
  /**
   * The landing page's preview: what settings, Archived lists and Sign out
   * do instead, as there's no account to open them on.
   */
  onTry?: () => void;
  /** Opens Invite people: to lists and Spaces, or by email just to join Sidetrack. */
  onInvite: () => void;
  /** Whether they can open /admin (ADMIN_USER_IDS); shows its link and the Admin tools. */
  admin?: boolean;
  /** Whether this deployment takes feedback (FEEDBACK_LIST_ID), which render reports are sent as. */
  feedbackEnabled?: boolean;
  /** On phones, Filter: how many are on, and opening the filter menu. */
  filter?: { count: number; onOpen: () => void };
  /** On phones, Send feedback: opens it. */
  onFeedback?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onSignOut() {
    startTransition(async () => {
      await signOut();
      forgetDrafts();
      // The next person on this device starts as someone new in PostHog,
      // still opted out if this browser was (AnalyticsPanel): reset forgets that.
      const optedOut = posthog.__loaded && posthog.has_opted_out_capturing();
      posthog.reset();
      if (optedOut) posthog.opt_out_capturing();
      router.push("/login");
      router.refresh();
    });
  }

  // The full SHA, for pasting into a bug report, an agent thread, or `git show`.
  const release = useCopy(RELEASE);

  const unseenPosts = useUnseenPosts();
  const theme = useTheme();
  const ThemeIcon = THEME_OPTIONS[theme].Icon;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          // The avatar is the button: the user's image once set (Profile),
          // else their initial. 28px (36px on touch) matches the header's
          // size="sm" buttons.
          <button
            ref={ref}
            type="button"
            // The dot is decoration: the menu's first row, What's new, says
            // how many there are.
            // ...except the filter count, which only the badge shows outside the menu.
            aria-label={filter && filter.count > 0 ? `Account, ${filter.count} ${filter.count === 1 ? "filter" : "filters"} on` : "Account"}
            // BoardHeader spaces it by this.
            data-account
            className="relative shrink-0 rounded-full outline-none transition-opacity hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {user ? (
              <UserAvatar user={user} size={28} className="touch:size-9! touch:text-lg!" />
            ) : (
              <CircleUserRound className="size-7 text-muted-foreground touch:size-9" />
            )}
            {unseenPosts > 0 && (
              <span
                aria-hidden
                className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-red-500 ring-2 ring-background sm:hidden"
              />
            )}
            {/* On phones, where Filter is in this menu, how many filters are
                on, filled like the Filter button's count elsewhere, so a
                board showing less than it has says so. Opposite the posts'
                dot. Decoration too: the menu's Filter row says it. */}
            {filter && filter.count > 0 && (
              <span
                aria-hidden
                className="absolute -right-1 -bottom-1 min-w-4 rounded-full bg-neutral-900 px-1 text-center text-[10px] leading-4 font-medium tabular-nums text-white ring-2 ring-background sm:hidden dark:bg-neutral-100 dark:text-neutral-900"
              >
                {filter.count}
              </span>
            )}
          </button>
        }
      />
      {/* Roomier than the primitive's default: wider, with more padding
          either side of each row, and separators still reaching the edges. */}
      <DropdownMenuContent
        align="end"
        className="min-w-64 p-1.5 [&_[role^=menuitem]]:px-2.5 [&_[role=separator]]:-mx-1.5"
      >
        {user && (
          <>
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <UserAvatar user={user} size={32} />
              <div className="min-w-0 text-sm">
                <div className="truncate font-medium">{user.name ?? assigneeName(user)}</div>
                {user.email && (
                  <div className="truncate text-xs text-muted-foreground">{user.email}</div>
                )}
              </div>
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        {/* One row however many there are, so they don't push the rest down
            until read. */}
        {unseenPosts > 0 && (
          <div className="sm:hidden">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Megaphone />
                What&apos;s new
                <DropdownMenuShortcut className="flex items-center gap-1.5 tracking-normal">
                  <span aria-hidden className="size-1.5 rounded-full bg-red-500" />
                  {unseenPosts}
                </DropdownMenuShortcut>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-72 max-w-[calc(100vw-1rem)] p-1.5">
                <PostsMenuItems />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
          </div>
        )}
        {(filter || onFeedback) && (
          <div className="sm:hidden">
            {filter && (
              <DropdownMenuItem onClick={filter.onOpen}>
                <ListFilter />
                Filter
                {filter.count > 0 && (
                  <DropdownMenuShortcut className="tracking-normal">
                    {filter.count} on
                  </DropdownMenuShortcut>
                )}
              </DropdownMenuItem>
            )}
            {onFeedback && (
              <DropdownMenuItem onClick={onFeedback}>
                <MessageSquarePlus />
                Send feedback
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
          </div>
        )}
        <DropdownMenuGroup>
          <SettingsLink page={AGENTS_PAGE} onTry={onTry} />
          <DropdownMenuItem onClick={onInvite}>
            <Users />
            People
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {/* Settings opens its pages beside it, and clicked goes to the
              first, Profile. On touch, where there's no hover, a tap goes
              straight there; the settings sidebar, or the Settings page on a phone, lists the rest. */}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger
              render={onTry ? undefined : <Link href="/settings/profile" />}
              onClick={onTry}
            >
              <Settings />
              Settings
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-52">
              {SETTINGS_MENU.map((group, i) => (
                <DropdownMenuGroup key={group.label}>
                  {i > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
                  {group.pages.map((page) => (
                    <SettingsLink key={page.href} page={page} onTry={onTry} />
                  ))}
                </DropdownMenuGroup>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <SettingsLink page={NOTIFICATIONS_PAGE} onTry={onTry} />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ThemeIcon />
              Theme
              <DropdownMenuShortcut className="tracking-normal">
                {THEME_OPTIONS[theme].label}
              </DropdownMenuShortcut>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(next: string) => setTheme(parseTheme(next))}
              >
                {THEMES.map((value) => {
                  const { label, Icon } = THEME_OPTIONS[value];
                  return (
                    <DropdownMenuRadioItem key={value} value={value}>
                      <Icon />
                      {label}
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onShowActivity}>
            <History />
            Activity
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onTry ?? onShowArchived}>
            <Archive />
            Archived lists{archivedCount > 0 ? ` (${archivedCount})` : ""}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {admin && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="px-2.5">Admin</DropdownMenuLabel>
              <DropdownMenuItem
                render={
                  <Link href="/admin">
                    <ChartColumn />
                    Usage
                  </Link>
                }
              />
              <DebugTools feedbackEnabled={feedbackEnabled} />
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        {/* Stays open so "Signing out…" shows until the redirect to /login;
            the preview's closes, for its toast. */}
        <DropdownMenuItem
          closeOnClick={!!onTry}
          onClick={onTry ?? onSignOut}
          disabled={pending}
        >
          <PendingLabel pending={pending} icon={LogOut} pendingLabel="Signing out">
            Sign out
          </PendingLabel>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Which build this is, for debugging. Empty RELEASE = local dev.
            Stays open so it can show "Copied". */}
        {RELEASE ? (
          <DropdownMenuItem
            closeOnClick={false}
            className="text-xs text-muted-foreground"
            onClick={() => void release.copy()}
          >
            {release.copied ? (
              <>
                <Check />
                Copied
              </>
            ) : (
              <>Version {RELEASE.slice(0, 7)}</>
            )}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled className="text-xs">
            Version dev
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A settings page's row; in the landing page's preview, what it does instead. */
function SettingsLink({ page: { href, label, Icon }, onTry }: { page: SettingsPage; onTry?: () => void }) {
  return onTry ? (
    <DropdownMenuItem onClick={onTry}>
      <Icon />
      {label}
    </DropdownMenuItem>
  ) : (
    <DropdownMenuItem
      render={
        <Link href={href}>
          <Icon />
          {label}
        </Link>
      }
    />
  );
}

/**
 * Admin tools for finding what's slow, in a menu of their own: React Scan's
 * switch, and while it's on, sending what it found (ReactScan.tsx).
 */
function DebugTools({ feedbackEnabled }: { feedbackEnabled: boolean }) {
  const scan = useReactScan();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Bug />
        Debug tools
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-52">
        <DropdownMenuCheckboxItem checked={scan.on} onCheckedChange={scan.toggle}>
          <ScanEye />
          React Scan
        </DropdownMenuCheckboxItem>
        {scan.on && feedbackEnabled && (
          <DropdownMenuItem onClick={() => void scan.send()}>
            <Send />
            Send render report
          </DropdownMenuItem>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
