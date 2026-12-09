import { createAuthClient } from "better-auth/react";
import { twoFactorClient, usernameClient } from "better-auth/client/plugins";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";

export const authClient = createAuthClient({
  // No onTwoFactorRedirect: LoginForm reads `twoFactorRedirect` from the
  // sign-in result and goes to /login/two-factor itself, keeping `next`.
  // oauthProviderClient: on a page reached from an app's OAuth request (the
  // URL carries its signed query), sign-in sends that query along, so Better
  // Auth carries on to the Allow page once there's a session.
  plugins: [usernameClient(), twoFactorClient(), oauthProviderClient()],
});

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  getSession,
  requestPasswordReset,
  resetPassword,
  changePassword,
  twoFactor,
} = authClient;

/**
 * Whether Better Auth answered with a redirect, which the auth client is
 * already following: sign-in during an app's OAuth request goes on to the
 * Allow page or back to the app, not to `next`.
 */
export function isAuthRedirect(data: unknown): boolean {
  return typeof data === "object" && data !== null && "redirect" in data && data.redirect === true;
}
