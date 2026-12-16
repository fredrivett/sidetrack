// The apps Settings → Agents connects, in a module with no DB or Node imports,
// so client components read the same lists as the server.

/** The apps Settings → Agents makes keys for, which it lists with the connected apps. */
export const KEY_APPS = ["Claude Code", "Cursor"] as const;
export type KeyApp = (typeof KEY_APPS)[number];
/** The apps that connect by signing in, each of which can act as its own agent (oauth-apps.ts). */
export const OAUTH_APPS = ["claude.ai", "ChatGPT"] as const;
export type OAuthAppName = (typeof OAUTH_APPS)[number];
/** The app a key or agent was made for on Settings → Agents, drawn with its mark. */
export type AgentApp = KeyApp | OAuthAppName;

/** Whether `app` is one that signs in (claude.ai, ChatGPT) rather than taking a key. */
export function signsIn(app: string | null | undefined): app is OAuthAppName {
  return !!app && (OAUTH_APPS as readonly string[]).includes(app);
}
