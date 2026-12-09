/**
 * Whether a page was reached from an app's OAuth request: Better Auth sends
 * the sign-in and Allow pages the app's request as a signed query, whose
 * signature is `sig`. Only says it's there; Better Auth checks it.
 */
export function isOAuthRequest(searchParams: { sig?: string | string[] }): boolean {
  return typeof searchParams.sig === "string";
}
