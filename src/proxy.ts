import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

// Proxy must not import shared modules with mutable state. Web auth is a
// cookie-presence check (the route handlers do real validation). MCP auth
// is enforced inside the /mcp route handler — it needs a DB lookup, which
// we keep out of the proxy. The proxy just lets /mcp requests through.

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // MCP endpoint is publicly reachable; the route handler verifies the
  // per-user API key and returns 401 if missing or unknown.
  if (pathname.startsWith("/mcp")) return NextResponse.next();
  // Same for GitHub's webhook deliveries: the route handler checks each one's
  // signature against the webhook's secret and returns 401 otherwise.
  if (pathname.startsWith("/api/github/")) return NextResponse.next();
  // And the email-in Worker's deliveries, checked against EMAIL_IN_SECRET.
  if (pathname.startsWith("/api/email/")) return NextResponse.next();
  // And a photo an agent uploads to its one-time URL, whose token is checked.
  if (pathname.startsWith("/api/sources/upload/")) return NextResponse.next();
  // And an image an agent uploads to attach to an item (attach_image), likewise.
  if (pathname.startsWith("/api/attachments/upload/")) return NextResponse.next();

  // Password reset pages must work signed-out: /forgot-password requests the
  // email, /reset-password is where the emailed link lands (with ?token=).
  // The landing page is public too (signed-out visitors see it at /, below),
  // and so is the changelog, with its images in public/changelog/ and posts'
  // drawings in public/posts/. And the privacy policy (app/privacy).
  if (
    pathname === "/welcome" ||
    pathname === "/changelog" ||
    pathname === "/privacy" ||
    pathname.startsWith("/changelog/") ||
    pathname.startsWith("/posts/") ||
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    // An invite's link, which signs up whoever it's for (app/invite/[token]).
    pathname.startsWith("/invite/") ||
    pathname.startsWith("/api/auth/") ||
    // OAuth discovery for /mcp, which apps read before anyone signs in.
    pathname.startsWith("/.well-known/oauth-")
  ) {
    return NextResponse.next();
  }

  // PWA static assets must be reachable unauthenticated: the browser fetches
  // the manifest, icons and iOS startup images (/icons/startup/) from <head>
  // even on the login page, and the service worker registers there and caches
  // the (data-free) /launch skeleton.
  if (
    pathname === "/manifest.webmanifest" ||
    pathname.startsWith("/icons/") ||
    pathname === "/sw.js" ||
    pathname === "/launch" ||
    // LatestDeploy asks which deploy is live from every page, login included.
    pathname === "/api/version"
  ) {
    return NextResponse.next();
  }

  // What search engines and link previews fetch: robots.txt, the sitemap and
  // the social card (src/app/opengraph-image.tsx, at /opengraph-image-<hash>).
  if (
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname.startsWith("/opengraph-image")
  ) {
    return NextResponse.next();
  }

  // Presence check only — the real session validation happens in route
  // handlers / RSCs via auth.api.getSession (which hits the DB). The proxy
  // just bounces unauthenticated traffic to /login so we don't render any
  // app shell first.
  if (!getSessionCookie(request)) {
    // Signed out, / is the landing page rather than the board, at the same
    // URL. A stale cookie still reaches the board, which sends it to /login.
    if (pathname === "/") {
      return NextResponse.rewrite(new URL("/welcome", request.url));
    }
    const loginUrl = new URL("/login", request.url);
    // With its search, so a link to an item (?item=) still opens it after signing in.
    loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  // The Agenda was renamed the Brief: old links and notifications open it.
  if (pathname === "/agenda") {
    const url = request.nextUrl.clone();
    url.pathname = "/brief";
    return NextResponse.redirect(url);
  }

  // Each view has its own path, served by the one board page (app/(board)) so
  // switching views in the browser (Kanban's switchView) never remounts it.
  // The view goes to the page, and its loading.tsx, in a request header, not
  // the search: there each view would be a different page to Next's router,
  // which switchView's replaceState doesn't tell, so the next refresh would
  // miss and two in a row reload the whole page (vercel/next.js#98323).
  if (VIEWS.includes(pathname.slice(1))) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    const headers = new Headers(request.headers);
    headers.set("x-board-view", pathname.slice(1));
    return NextResponse.rewrite(url, { request: { headers } });
  }
  // / opens the Brief; links from before views had paths (?view=, or ?p=
  // for a list on the board) open the view they meant.
  if (pathname === "/") {
    const url = request.nextUrl.clone();
    const view = url.searchParams.get("view") ?? "";
    url.searchParams.delete("view");
    url.pathname = VIEWS.includes(view)
      ? `/${view}`
      : view === "agenda"
        ? "/brief"
      : url.searchParams.has("p") && view !== "today" && view !== "no-date"
        ? "/board"
        : "/brief";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

const VIEWS = ["brief", "board", "rewind", "check-ins", "archived"];

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
