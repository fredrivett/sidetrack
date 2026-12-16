// The Agenda's Get started steps, shared by the server that works out where
// the user is with them (core/getStarted.ts) and the stack that shows them.

/** The steps in the order they're offered. */
// The board's own habits first (dates, then repeats, then labels), then
// getting it onto devices; `notifications` after the phone, which an iPhone
// needs before it can turn them on. Each step is only offered once it's
// useful, such as repeats once something has a date (`waitsFor` in
// core/getStarted.ts), so most join the stack later, in their place here.
export const GET_STARTED_STEPS = [
  "lists",
  "date",
  "repeat",
  "label",
  "phone",
  "notifications",
  "computer",
  "share",
  "secure",
  "agent",
] as const;
export type GetStartedStep = (typeof GET_STARTED_STEPS)[number];

/** Each step's name, as the stack and /admin show it. */
export const GET_STARTED_TITLES: Record<GetStartedStep, string> = {
  lists: "Create your first list",
  date: "Give something a date",
  repeat: "Make something repeat",
  label: "Create your first label",
  notifications: "Turn on notifications",
  secure: "Secure your account",
  phone: "Add Sidetrack to your Home Screen",
  computer: "Install Sidetrack on your computer",
  share: "Share with someone",
  agent: "Let an agent work on your lists",
};

/**
 * Where the app can be installed as its own app: a phone or tablet's Home
 * Screen, or a computer (Add to Dock, or Install in Chrome or Edge). Each is
 * also the step installing there ticks.
 */
export const INSTALL_PLATFORMS = ["phone", "computer"] as const;
export type InstallPlatform = (typeof INSTALL_PLATFORMS)[number];

export interface GetStarted {
  /** The steps offered to this user now, in order: the ones the list shows and counts. */
  steps: GetStartedStep[];
  /** Which steps are done. */
  done: Record<GetStartedStep, boolean>;
  /** The steps still to do, front card first: default order, then Later's. */
  queue: GetStartedStep[];
  /** The steps still to do that the user sent to the back with Later. */
  later: GetStartedStep[];
  collapsed: boolean;
  /** Handles of people who haven't accepted the user's invites yet, while share isn't done. */
  pendingInvites: string[];
}
