import {
  Bell,
  Bot,
  Boxes,
  CalendarDays,
  KeyRound,
  Laptop,
  Mail,
  Sunrise,
  UserRound,
  Users,
} from "lucide-react";
import type { ComponentType } from "react";
import { GitHubMark } from "@/components/GitHubMark";

export type SettingsPage = {
  href: string;
  label: string;
  Icon: ComponentType<{ className?: string }>;
  /** One line on the Settings index, saying what's there. */
  about: string;
  /** Shown only to someone with a device to list (Settings → Devices). */
  onlyWithDevices?: true;
  /** More words ⌘K finds it by, beyond its label and `about`. */
  keywords?: string[];
};

// Those the account menu also shows on their own rows (UserMenu).
export const NOTIFICATIONS_PAGE: SettingsPage = {
  href: "/settings/notifications",
  label: "Notifications",
  Icon: Bell,
  about: "Push on this device, and what you hear about",
  keywords: ["alerts", "email"],
};

export const AGENTS_PAGE: SettingsPage = {
  href: "/settings/agents",
  label: "Agents",
  Icon: Bot,
  about: "Connect Claude, ChatGPT or Cursor, or your own agents",
  keywords: ["ai", "bots", "automation", "claude", "claude code", "chatgpt", "cursor", "mcp", "connect"],
};

export const PEOPLE_PAGE: SettingsPage = {
  href: "/settings/people",
  label: "People",
  Icon: Users,
  about: "Who you share with, what they can do, and inviting more",
  keywords: ["collaborators", "members", "invite", "share", "friends", "access", "roles"],
};

/**
 * Every settings page, grouped as the settings sidebar and index show them.
 * The account menu's Settings lists the same pages, in the same order,
 * except Devices (SETTINGS_MENU).
 */
export const SETTINGS_GROUPS: { label: string; pages: SettingsPage[] }[] = [
  {
    label: "Account",
    pages: [
      {
        href: "/settings/profile",
        label: "Profile",
        Icon: UserRound,
        about: "Username, avatar, password, two-factor",
        keywords: ["account", "photo", "picture", "2fa"],
      },
      NOTIFICATIONS_PAGE,
      {
        href: "/settings/devices",
        label: "Devices",
        Icon: Laptop,
        about: "Where you use the Mac app",
        onlyWithDevices: true,
      },
    ],
  },
  {
    label: "Brief",
    pages: [
      {
        href: "/settings/greeting",
        label: "Brief greeting",
        Icon: Sunrise,
        about: "How long it is, in your own words",
        keywords: ["message", "morning"],
      },
      {
        href: "/settings/calendars",
        label: "Calendars",
        Icon: CalendarDays,
        about: "Events your Brief knows about",
        keywords: ["google", "icloud", "caldav", "ics", "schedule"],
      },
    ],
  },
  {
    label: "Sharing",
    pages: [
      PEOPLE_PAGE,
      {
        href: "/settings/spaces",
        label: "Spaces",
        Icon: Boxes,
        about: "Share every list in a Space with the people in it",
        keywords: ["teams", "workspaces", "members", "invite"],
      },
    ],
  },
  {
    label: "Connections",
    pages: [
      AGENTS_PAGE,
      {
        href: "/settings/keys",
        label: "API keys",
        Icon: KeyRound,
        about: "Let MCP clients and agents use your board",
        keywords: ["tokens", "integrations"],
      },
      {
        href: "/settings/github",
        label: "GitHub",
        Icon: GitHubMark,
        about: "Link items to pull requests, and complete them on merge",
        keywords: ["webhook", "prs", "integrations"],
      },
      {
        href: "/settings/email",
        label: "Email forwarding",
        Icon: Mail,
        about: "Forward emails in to triage",
        keywords: ["inbox", "address", "mail"],
      },
    ],
  },
];

/** The settings groups someone sees: Devices only once they have one. */
export function settingsGroups(hasDevices: boolean) {
  return SETTINGS_GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => hasDevices || !p.onlyWithDevices) }));
}

// The account menu leaves out Devices, which only Mac app users have: it
// would need the board to load them, and Settings is one tap away.
export const SETTINGS_MENU = settingsGroups(false);
export const SETTINGS_PAGES = SETTINGS_MENU.flatMap((g) => g.pages);
