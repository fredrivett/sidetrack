import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { AuthShell, AuthTitle } from "@/components/AuthShell";
import { ConsentButtons } from "@/components/ConsentButtons";
import { auth } from "@/auth/better-auth";
import { getCurrentSession } from "@/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Connect an app", robots: { index: false } };

type Params = Record<string, string | string[] | undefined>;

/**
 * The app's OAuth request, as Better Auth signed it, or null if it was
 * changed or has run out (10 minutes). Only the signed parameters count.
 */
async function verifiedRequest(params: Params): Promise<URLSearchParams | null> {
  const all = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) all.append(key, v);
  }
  const signed = new Set(["sig", "ba_param", ...all.getAll("ba_param")]);
  const query = new URLSearchParams([...all].filter(([key]) => signed.has(key))).toString();
  const { secret } = await auth.$context;
  return (await verifyOAuthQueryParams(query, secret)) ? new URLSearchParams(query) : null;
}

/** A URL's host, or the whole value when it has none (an app's own scheme). */
function hostOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}

/**
 * Where an app such as claude.ai or ChatGPT asks to use someone's Sidetrack
 * over /mcp, after they've signed in (Better Auth's mcp plugin sends them here,
 * its consentPage). Allow connects it; Settings → Agents disconnects it.
 */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const request = await verifiedRequest(params);
  // Signed out meanwhile (a stale session): sign in again with the app's
  // request, which then comes back here.
  if (!(await getCurrentSession())) redirect(request ? `/login?${request}` : "/login");
  const clientId = request?.get("client_id");
  const client = clientId
    ? await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: await headers() }).catch(() => null)
    : null;

  if (!request || !client) {
    return (
      <AuthShell>
        <AuthTitle title="This link has run out">
          Go back to the app and connect Sidetrack again.
        </AuthTitle>
      </AuthShell>
    );
  }

  // An app names itself, so its name proves nothing: show where the request
  // came from (its metadata document's host) and where it goes back to.
  const name = client.client_name || hostOf(client.client_id) || "An app";
  const from = hostOf(client.client_id);
  const returnsTo = hostOf(request.get("redirect_uri"));
  return (
    <AuthShell>
      <AuthTitle title={`Connect ${name}?`}>
        {name} wants to use your Sidetrack. It can read and change every list you can open, as you.
      </AuthTitle>
      <dl className="space-y-1 text-sm">
        {from && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Asked by</dt>
            <dd className="truncate font-medium">{from}</dd>
          </div>
        )}
        {returnsTo && returnsTo !== from && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Returns to</dt>
            <dd className="truncate font-medium">{returnsTo}</dd>
          </div>
        )}
      </dl>
      <ConsentButtons name={name} />
      <p className="text-center text-xs text-muted-foreground">
        Disconnect it any time from Settings → Agents.
      </p>
    </AuthShell>
  );
}
